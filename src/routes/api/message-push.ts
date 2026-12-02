import { createFileRoute } from "@tanstack/react-router";
import { timingSafeEqual } from "node:crypto";
import * as webpush from "web-push";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

function safeSecretEqual(expected: string, received: string): boolean {
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(received, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

export const Route = createFileRoute("/api/message-push")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let payload: { messageId?: string; senderId?: string; recipientId?: string };
        try { payload = await request.json(); }
        catch { return new Response("Invalid JSON", { status: 400 }); }

        const { messageId, senderId, recipientId } = payload;
        const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
        if (!messageId || !uuid.test(messageId) || !senderId || !uuid.test(senderId) ||
            !recipientId || !uuid.test(recipientId) || senderId === recipientId) {
          return new Response("Invalid message event", { status: 400 });
        }

        const publicKey = process.env.VAPID_PUBLIC_KEY;
        const privateKey = process.env.VAPID_PRIVATE_KEY;
        if (!publicKey || !privateKey) return new Response("Message push delivery is not configured", { status: 503 });

        const { data: expected, error: secretError } = await (supabaseAdmin as any).rpc("get_nexora_call_push_secret");
        const received = request.headers.get("x-nexora-call-secret") ?? "";
        if (secretError || typeof expected !== "string" || !safeSecretEqual(expected, received)) {
          return new Response("Unauthorized", { status: 401 });
        }

        const { data: message, error: messageError } = await supabaseAdmin
          .from("direct_messages")
          .select("id, sender_id, recipient_id, deleted_at, expires_at")
          .eq("id", messageId)
          .eq("sender_id", senderId)
          .eq("recipient_id", recipientId)
          .maybeSingle();
        if (messageError || !message || message.deleted_at ||
            (message.expires_at && Date.parse(message.expires_at) <= Date.now())) {
          return Response.json({ sent: 0, stale: true });
        }

        const { data: subscriptions, error: subscriptionsError } = await supabaseAdmin
          .from("push_subscriptions")
          .select("endpoint, subscription")
          .eq("user_id", recipientId);
        if (subscriptionsError) return new Response("Could not load notification subscriptions", { status: 500 });
        if (!subscriptions?.length) return Response.json({ sent: 0, noSubscription: true });

        webpush.setVapidDetails(
          process.env.VAPID_SUBJECT ?? "mailto:notifications@nexora.app",
          publicKey,
          privateKey,
        );
        const senderPath = encodeURIComponent(senderId);
        const notification = JSON.stringify({
          type: "new-message",
          messageId,
          title: "New message",
          body: "You have a new message in NEXORA.",
          url: "/messages?recipient=" + senderPath,
          tag: "nexora-message-" + messageId,
        });
        let sent = 0;
        const expired: string[] = [];
        await Promise.all(subscriptions.map(async (row) => {
          try {
            await webpush.sendNotification(row.subscription as webpush.PushSubscription, notification, {
              TTL: 3600,
              urgency: "normal",
            });
            sent += 1;
          } catch (error) {
            const statusCode = (error as { statusCode?: number }).statusCode;
            if (statusCode === 404 || statusCode === 410) expired.push(row.endpoint);
            else console.warn("[NEXORA message push] Delivery failed", statusCode ?? error);
          }
        }));
        if (expired.length) await supabaseAdmin.from("push_subscriptions").delete().in("endpoint", expired);
        return Response.json({ sent, expired: expired.length });
      },
    },
  },
});
