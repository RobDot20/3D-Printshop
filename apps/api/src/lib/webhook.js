/**
 * Sends a fire-and-forget order notification to Discord, Telegram Bot API, or a generic JSON webhook.
 */
export async function sendOrderWebhook(order) {
  const webhookUrl = process.env.ORDER_WEBHOOK_URL?.trim();
  if (!webhookUrl) return;

  const deliveryLabel = order.deliveryMethod === 'LOCAL_PICKUP' ? 'Ridicare personală' : 'Curier';
  const itemCount = Array.isArray(order.items)
    ? order.items.reduce((sum, item) => sum + Number(item.quantity || 1), 0)
    : 0;
  const totalFormatted = Number(order.totalPrice || 0).toFixed(2);

  const lines = [
    `🆕 Comandă nouă: ${order.orderCode}`,
    `Client: ${order.customerName} (${order.customerPhone})`,
    `Livrare: ${deliveryLabel}`,
    `Produse: ${itemCount} buc.`,
    `Total: ${totalFormatted} RON`,
  ];
  const message = lines.join('\n');

  let payload;
  try {
    const parsed = new URL(webhookUrl);
    if (parsed.hostname.includes('discord.com') || parsed.hostname.includes('discordapp.com')) {
      payload = { content: message };
    } else if (parsed.hostname === 'api.telegram.org' && parsed.pathname.includes('/sendMessage')) {
      const chatId = parsed.searchParams.get('chat_id');
      payload = chatId ? { chat_id: chatId, text: message } : { text: message };
    } else {
      payload = {
        content: message,
        text: message,
        orderCode: order.orderCode,
        totalPrice: Number(order.totalPrice),
        deliveryMethod: order.deliveryMethod,
      };
    }

    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(5000),
    });

    if (!res.ok) {
      console.warn(`[Webhook] Non-OK response (${res.status}) for order ${order.orderCode}`);
    }
  } catch (err) {
    console.warn(`[Webhook] Failed to send notification for ${order.orderCode}:`, err.message);
  }
}
