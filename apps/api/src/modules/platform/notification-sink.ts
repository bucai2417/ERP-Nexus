import { and, eq } from 'drizzle-orm';
import type { Database } from '../../db/client';
import { notification, notificationChannel, notificationDispatch } from '../../db/schema';

export async function pushNotification(
  tx: Database,
  input: {
    tenantId: string;
    userId: string;
    type?: string;
    title: string;
    content?: string | null;
    link?: string | null;
  },
): Promise<void> {
  const [row] = await tx
    .insert(notification)
    .values({
      tenantId: input.tenantId,
      userId: input.userId,
      type: input.type ?? 'SYSTEM',
      title: input.title.slice(0, 200),
      content: input.content ? input.content.slice(0, 500) : null,
      link: input.link ?? null,
    })
    .returning({ id: notification.id });
  const [channel] = await tx
    .select({ id: notificationChannel.id })
    .from(notificationChannel)
    .where(and(eq(notificationChannel.tenantId, input.tenantId), eq(notificationChannel.enabled, true)))
    .limit(1);
  if (channel) {
    await tx.insert(notificationDispatch).values({
      tenantId: input.tenantId,
      notificationId: row.id,
      title: input.title.slice(0, 200),
      content: input.content ? input.content.slice(0, 500) : null,
      link: input.link ?? null,
    });
  }
}
