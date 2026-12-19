export type ConnectionField = {
  key: string
  label: string
  kind?: 'id' | 'url' | 'phone' | 'mode' | 'password'
  hint?: string
}
export type Connection = {
  id: string
  name: string
  group: 'Inbox' | 'Tools' | 'Planned'
  description: string
  fields: ConnectionField[]
}
const appSecret = {
  key: 'META_APP_SECRET',
  label: 'Meta app secret',
  hint: 'your Meta app → App settings → Basic → App secret → Show. Shared by Messenger and Instagram.',
}
export const connections: Connection[] = [
  {
    id: 'messenger',
    name: 'Messenger',
    group: 'Inbox',
    description:
      'Check your Page token with Meta. The server uses your app credentials to verify the connection. Confirm the Page ID before saving.',
    fields: [
      appSecret,
      {
        key: 'META_PAGE_TOKEN',
        label: 'Page access token',
        hint: 'Messenger API Settings → Generate access tokens → your Facebook Page.',
      },
      {
        key: 'META_PAGE_ID',
        label: 'Facebook Page ID (optional)',
        kind: 'id',
        hint: 'Copy the digits below your Page name in Generate access tokens. The App ID is different.',
      },
    ],
  },
  {
    id: 'instagram',
    name: 'Instagram',
    group: 'Inbox',
    description:
      'Choose the same login method as in your Meta app. Unified Login checks which professional account is assigned to the token.',
    fields: [
      appSecret,
      { key: 'INSTAGRAM_MODE', label: 'Login method', kind: 'mode' },
      { key: 'INSTAGRAM_ID', label: 'Instagram professional account ID', kind: 'id' },
      { key: 'INSTAGRAM_TOKEN', label: 'Instagram user access token' },
    ],
  },
  {
    id: 'whatsapp',
    name: 'WhatsApp',
    group: 'Inbox',
    description:
      'Use a Cloud API number. If you use the mobile app, check Coexistence first. Subscribe to messages at /webhooks/whatsapp. Only approved text replies are sent.',
    fields: [
      {
        key: 'WHATSAPP_BUSINESS_ID',
        label: 'WhatsApp Business Account ID',
        kind: 'id',
        hint: 'Copy the WABA ID from WhatsApp → API Setup in your Meta app.',
      },
      {
        key: 'WHATSAPP_PHONE_ID',
        label: 'Phone number ID',
        kind: 'id',
        hint: 'Use the numeric ID under the sending number in API Setup.',
      },
      {
        key: 'WHATSAPP_TOKEN',
        label: 'WhatsApp access token',
        hint: 'Use a WhatsApp Cloud API token for this number. Test tokens expire.',
      },
      {
        key: 'WHATSAPP_APP_SECRET',
        label: 'WhatsApp app secret',
        hint: 'App settings → Basic → App secret in the app with WhatsApp enabled. This is saved separately.',
      },
    ],
  },
  {
    id: 'hostinger',
    name: 'Hostinger Mail',
    group: 'Inbox',
    description:
      'Check IMAP and SMTP sign-in for hello@studio.test. This sends no mail and reads no messages.',
    fields: [{ key: 'HOSTINGER_PASSWORD', label: 'Mailbox password', kind: 'password' }],
  },
  {
    id: 'anthropic',
    name: 'Claude',
    group: 'Tools',
    description:
      'Available for the optional Claude sample test. Saving leaves local enquiry processing unchanged.',
    fields: [{ key: 'ANTHROPIC_API_KEY', label: 'Anthropic API key' }],
  },
  {
    id: 'openai',
    name: 'OpenAI',
    group: 'Tools',
    description:
      'Powers Skills. Saving a key starts analysis for enabled channels if OpenAI processing is authorised.',
    fields: [{ key: 'OPENAI_API_KEY', label: 'OpenAI API key' }],
  },
  {
    id: 'github',
    name: 'GitHub',
    group: 'Tools',
    description: 'Store a repository token for future development workflows.',
    fields: [{ key: 'GITHUB_TOKEN', label: 'Personal access token' }],
  },
  {
    id: 'n8n',
    name: 'n8n',
    group: 'Tools',
    description: 'Store the address of your n8n instance and its API key.',
    fields: [
      { key: 'N8N_URL', label: 'Instance URL', kind: 'url' },
      { key: 'N8N_API_KEY', label: 'n8n API key' },
    ],
  },
  {
    id: 'telegram',
    name: 'Telegram',
    group: 'Planned',
    description: 'Telegram Bot API',
    fields: [{ key: 'TELEGRAM_BOT_TOKEN', label: 'Bot token' }],
  },
  {
    id: 'sms',
    name: 'SMS',
    group: 'Planned',
    description: 'Twilio SMS',
    fields: [
      { key: 'TWILIO_ACCOUNT_SID', label: 'Account SID' },
      { key: 'TWILIO_AUTH_TOKEN', label: 'Auth token' },
      {
        key: 'TWILIO_FROM',
        label: 'Sending number',
        kind: 'phone',
        hint: 'Use international format, including + and country code.',
      },
    ],
  },
  {
    id: 'linkedin',
    name: 'LinkedIn',
    group: 'Planned',
    description: 'LinkedIn developer app',
    fields: [
      { key: 'LINKEDIN_CLIENT_ID', label: 'Client ID' },
      { key: 'LINKEDIN_CLIENT_SECRET', label: 'Client secret' },
    ],
  },
  {
    id: 'x',
    name: 'X',
    group: 'Planned',
    description: 'X developer app',
    fields: [
      { key: 'X_CLIENT_ID', label: 'Client ID' },
      { key: 'X_CLIENT_SECRET', label: 'Client secret' },
    ],
  },
]
export type ConnectionState = {
  id: string
  saved: string[]
  linked: boolean
  unified?: boolean
  legacy: boolean
  revision: string
}
export type Preview = {
  message: string
  proof: string
  expires: number
  pageId?: string
  instagramId?: string
}
