// 1. CARREGAMENTO INICIAL
require('dotenv').config();
const express = require('express');
const { createClient } = require('@supabase/supabase-js');
const cors = require('cors');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);

// Configuração do Socket.io
const io = new Server(server, {
    cors: { origin: "http://localhost:3001", methods: ["GET", "POST"] }
});

app.use(express.json());
app.use(cors());

// 2. CONEXÃO COM O SUPABASE
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY);

// 3. LOGICA DE REAL-TIME
io.on('connection', (socket) => {
    console.log('⚡ Dashboard conectado');
});

// 4. ROTA DO WEBHOOK DA YAMPI
app.post('/webhook-yampi', async (req, res) => {
    const resource = req.body.resource || {};
    const promocodeData = resource.promocode?.data || {};
    const cupom = promocodeData.code;
    const valorVenda = Number(resource.value_total) || 0;
    const statusPedido = resource.status?.data?.alias || 'unknown';
    const nomeCliente = resource.customer?.data?.name || 'Cliente';

    if (!cupom) return res.status(200).send('Sem cupom.');

    try {
        const { data: influencer } = await supabase.from('influencers').select('cost').eq('coupon', cupom).single();
        let roiStatus = 'pendente'; 
        if (influencer && influencer.cost > 0) {
            roiStatus = (valorVenda / influencer.cost) >= 3 ? 'verde' : 'vermelho';
        }

        await supabase.from('sales').insert([{
            order_id: String(resource.id),
            coupon: cupom,
            value: valorVenda,
            status: statusPedido,
            roi_status: roiStatus,
            created_at: resource.created_at?.date || new Date()
        }]);

        if (statusPedido === 'waiting_payment') {
            io.emit('nova_pendencia', { mensagem: `Pendência: ${nomeCliente} (Cupom: ${cupom})`, valor: valorVenda });
        }
        console.log(`✅ Venda: ${cupom} | Status: ${statusPedido}`);
    } catch (err) { console.error('Erro:', err.message); }
    res.status(200).send('OK');
});

// 5. ROTAS DO DASHBOARD
app.get('/api/dashboard/ranking', async (req, res) => {
    const { data: sales } = await supabase.from('sales').select('coupon, value, roi_status');
    const stats = (sales || []).reduce((acc, sale) => {
        if (!acc[sale.coupon]) acc[sale.coupon] = { total: 0, sales_count: 0, status: sale.roi_status };
        acc[sale.coupon].total += Number(sale.value);
        acc[sale.coupon].sales_count += 1;
        acc[sale.coupon].status = sale.roi_status; 
        return acc;
    }, {});
    const top5 = Object.entries(stats).map(([coupon, data]) => ({ coupon, ...data })).sort((a, b) => b.total - a.total).slice(0, 5);
    res.status(200).json(top5);
});

// NOVA ROTA: Vendas Recentes para a Tabela
app.get('/api/dashboard/recent-sales', async (req, res) => {
    const { data, error } = await supabase.from('sales').select('*').order('created_at', { ascending: false }).limit(10);
    if (error) return res.status(500).json(error);
    res.status(200).json(data);
});

const PORT = 3000;
server.listen(PORT, () => console.log(`🚀 API ON na porta ${PORT}`));