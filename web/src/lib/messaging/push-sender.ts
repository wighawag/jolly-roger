/**
 * missiv's sender name at push-notification-server: the name its token carries
 * there (`PUSH_TOKENS` entry `missiv@<domain>:<sha256>`), so a subscription
 * takes a direct message's push only when it accepts `missiv` (the messages
 * pane's switch, demo-fixes DF19c; `#lib/push/senders` names the others).
 */
export const MISSIV_SENDER = 'missiv';
