import { createFileRoute } from "@tanstack/react-router";
import * as webpush from "web-push";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const Route = createFileRoute("/api/channel-push")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let payload: { messageId?: string };
        try {
          payload = await request.json();
        } catch {
          return new Response("Invalid JSON", { status: 400 });
        }

        const messageId = payload.messageId;
        if (!messageId || !UUID.test(messageId)) {
          return new Response("Invalid channel message", { status: 400 });
        }

        const authorization = request.headers.get("authorization") ?? "";
        const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
        if (!token) return new Response("Authentication required", { status: 401 });

        const { data: authData, error: authError } = await supabaseAdmin.auth.getUser(token);
        const senderId = authData.user?.id;
        if (authError || !senderId) return new Response("Invalid session", { status: 401 });

        const publicKey = process.env.VAPID_PUBLIC_KEY;
        const privateKey = process.env.VAPID_PRIVATE_KEY;
        if (!publicKey || !privateKey) {
          return new Response("Channel push delivery is not configured", { status: 503 });
        }

        const { data: message, error: messageError } = await supabaseAdmin
          .from("channel_messages")
          .select("id,channel_id,sender_id,message_type")
          .eq("id", messageId)
          .eq("sender_id", senderId)
          .maybeSingle();
        if (messageError || !message) return Response.json({ sent: 0, stale: true });

        const [{ data: channel, error: channelError }, { data: members, error: membersError }] = await Promise.all([
          supabaseAdmin.from("channels").select("id,name").eq("id", message.channel_id).maybeSingle(),
          (supabaseAdmin as any).from("channel_members")
            .select("user_id")
            .eq("channel_id", message.channel_id)
            .eq("muted", false)
            .eq("push_enabled", true)
            .neq("user_id", senderId),
        ]);
        if (channelError || membersError) {
          console.error("[NEXORA channel push] Recipient lookup failed", channelError ?? membersError);
          return new Response("Could not load channel recipients", { status: 500 });
        }

        const recipientIds = [...new Set((members ?? []).map((member: { user_id: string }) => member.user_id))];
        if (!recipientIds.length) return Response.json({ sent: 0, noRecipients: true });

        const { data: subscriptions, error: subscriptionsError } = await supabaseAdmin
          .from("push_subscriptions")
          .select("endpoint,subscription")
          .in("user_id", recipientIds);
        if (subscriptionsError) return new Response("Could not load notification subscriptions", { status: 500 });
        if (!subscriptions?.length) return Response.json({ sent: 0, noSubscription: true });

        // A message may trigger this endpoint more than once (e.g. client retries).
        // Record delivery intent once to avoid repeated lock-screen notifications.
        const { data: delivery, error: deliveryError } = await (supabaseAdmin as any)
          .from("channel_push_deliveries")
          .insert({ message_id: messageId })
          .select("message_id")
          .maybeSingle();
        if (deliveryError?.code === "23505") return Response.json({ sent: 0, duplicate: true });
        if (deliveryError) {
          console.error("[NEXORA channel push] Could not record delivery", deliveryError);
          return new Response("Could not prepare channel notification", { status: 500 });
        }
        if (!delivery) return Response.json({ sent: 0, duplicate: true });

        webpush.setVapidDetails(
          process.env.VAPID_SUBJECT ?? "mailto:notifications@nexora.app",
          publicKey,
          privateKey,
        );
        const title = channel?.name ? "New update in " + channel.name : "New channel update";
        const body = message.message_type === "poll"
          ? "A new poll is waiting for you. Tap to view it."
          : "A new channel update is waiting for you. Tap to view it.";
        const notification = JSON.stringify({
          type: "channel-update",
          channelId: message.channel_id,
          messageId,
          title,
          body,
          url: "/channels/" + message.channel_id,
          tag: "nexora-channel-" + messageId,
        });

        let sent = 0;
        const expired: string[] = [];
        await Promise.all(subscriptions.map(async (row) => {
          try {
            await webpush.sendNotification(
              row.subscription as webpush.PushSubscription,
              notification,
              { TTL: 3600, urgency: "normal" },
            );
            sent += 1;
          } catch (error) {
            const statusCode = (error as { statusCode?: number }).statusCode;
            if (statusCode === 404 || statusCode === 410) expired.push(row.endpoint);
            else console.warn("[NEXORA channel push] Delivery failed", statusCode ?? error);
          }
        }));
        if (expired.length) {
          await supabaseAdmin.from("push_subscriptions").delete().in("endpoint", expired);
        }
        return Response.json({ sent, expired: expired.length });
      },
    },
  },
});
