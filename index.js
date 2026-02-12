require('dotenv').config();
const express = require('express');
const cors = require('cors');
const TelegramBot = require('node-telegram-bot-api');

const app = express();
app.use(cors());
app.use(express.json());

// Telegram Bot Setup
const token = process.env.TELEGRAM_BOT_TOKEN;
if (!token) {
    console.error('❌ TELEGRAM_BOT_TOKEN is missing in .env');
    process.exit(1);
}

const bot = new TelegramBot(token, {
    polling: true,
});

// تخزين مؤقت للـ OTP (Maps chatId -> {otp, expiresAt})
const otpStore = new Map();

/**
 * توليد OTP
 */
function generateOtp() {
    return Math.floor(100000 + Math.random() * 900000).toString();
}

/**
 * Capture Chat ID on first message
 * This helps the developer/user know their Chat ID to use in the implementation.
 */
/**
 * Capture Chat ID and handle Deep Linking
 * Example: User clicks t.me/bot?start=967770000000
 * Msg text will be: "/start 967770000000"
 */
bot.on('message', (msg) => {
    const chatId = msg.chat.id;
    const text = msg.text || '';
    const username = msg.chat.username ? `@${msg.chat.username}` : 'No Username';
    const firstName = msg.from.first_name || '';

    console.log(`📩 New Message from ${username} (${firstName}): ${text}`);

    // Check for Deep Link /start <phone>
    if (text.startsWith('/start')) {
        const parts = text.split(' ');
        if (parts.length > 1) {
            const phoneParam = parts[1]; // This is the phone number passed from the app
            console.log('🔗 LINKING REQUEST DETECTED:');
            console.log(`   📱 Phone: ${phoneParam}`);
            console.log(`   🆔 ChatID: ${chatId}`);
            console.log('   ✅ PLEASE SAVE THIS CHAT ID IN FIRESTORE FOR THIS USER');

            bot.sendMessage(chatId, `✅ Welcome ${firstName}!\nRunning setup for phone: ${phoneParam}\n\nYour Chat ID: \`${chatId}\``, { parse_mode: 'Markdown' });

            // Store in memory for immediate retrieval by the app
            otpStore.set('PHONE_' + phoneParam, { chatId, timestamp: Date.now() });
        } else {
            bot.sendMessage(chatId, `👋 Hello! Your Chat ID is: \`${chatId}\``, { parse_mode: 'Markdown' });
        }
    }
});

/**
 * API: جلب Chat ID بواسطة رقم الهاتف (لعملية الربط)
 */
app.get('/get-chat-id', (req, res) => {
    const { phone } = req.query;
    if (!phone) return res.status(400).json({ error: 'Phone required' });

    const key = 'PHONE_' + phone;
    const record = otpStore.get(key);

    if (record) {
        // Return Chat ID and remove from store (one-time use)
        // otpStore.delete(key); // Optional: keep it for a bit or delete
        res.json({ chatId: record.chatId });
    } else {
        res.status(404).json({ error: 'Not linked yet' });
    }
});

/**
 * API: إرسال OTP
 * Expects: { "chatId": "123456789" }
 */
app.post('/send-otp', async (req, res) => {
    const { chatId } = req.body;

    if (!chatId) {
        return res.status(400).json({ error: 'chatId is required' });
    }

    const otp = generateOtp();
    otpStore.set(chatId.toString(), {
        otp,
        expiresAt: Date.now() + 2 * 60 * 1000, // صالح دقيقتين
    });

    console.log(`🔐 Generated OTP for ChatID ${chatId}: ${otp}`);

    try {
        await bot.sendMessage(
            chatId,
            `🔐 رمز التحقق الخاص بك هو:\n\n*${otp}*\n\n⏳ صالح لمدة دقيقتين`,
            { parse_mode: 'Markdown' }
        );

        res.json({ success: true });
    } catch (err) {
        console.error('❌ Failed to send Telegram message:', err.message);
        res.status(500).json({ error: 'Failed to send OTP via Telegram' });
    }
});

/**
 * API: التحقق من OTP
 * Expects: { "chatId": "123456789", "otp": "123456" }
 */
app.post('/verify-otp', (req, res) => {
    const { chatId, otp } = req.body;

    if (!chatId || !otp) {
        return res.status(400).json({ error: 'chatId and otp are required' });
    }

    const record = otpStore.get(chatId.toString());

    if (!record) {
        return res.status(400).json({ error: 'OTP not found or expired' });
    }

    if (Date.now() > record.expiresAt) {
        otpStore.delete(chatId.toString());
        return res.status(400).json({ error: 'OTP expired' });
    }

    if (record.otp !== otp) {
        return res.status(400).json({ error: 'Invalid OTP' });
    }

    // OTP Correct
    otpStore.delete(chatId.toString());
    res.json({ success: true });
});

const PORT = process.env.PORT || 4000;
app.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 Telegram OTP Server running on port ${PORT}`);
});
