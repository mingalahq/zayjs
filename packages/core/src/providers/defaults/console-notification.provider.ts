import { generateEntityId } from "@zay/db";
import type { NotificationInput, NotificationProvider, NotificationResult } from "@zay/types";

/**
 * Built-in zero-plugin Console Notification Provider.
 */
/** Max retained messages; bounds memory and limits how long reset/invite tokens linger in the heap. */
const MAX_SENT_LOG_ENTRIES = 100;

export class ConsoleNotificationProvider implements NotificationProvider {
  readonly id = "console";
  readonly sentLog: Array<NotificationInput & { messageId: string }> = [];

  constructor(private readonly silent = false) {}

  async send(input: NotificationInput): Promise<NotificationResult> {
    const messageId = generateEntityId("ntf");
    this.sentLog.push({ ...input, messageId });

    if (this.sentLog.length > MAX_SENT_LOG_ENTRIES) {
      this.sentLog.splice(0, this.sentLog.length - MAX_SENT_LOG_ENTRIES);
    }

    if (!this.silent) {
      console.info(
        `[zay:notification:${input.channel}] to=${input.to} template=${input.template} id=${messageId}`,
      );
    }

    return {
      messageId,
      channel: input.channel,
      delivered: true,
    };
  }
}
