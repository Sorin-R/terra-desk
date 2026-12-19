import { checkFacebookPage } from '../packages/workflows/facebook-page.ts'
import { metaId, metaToken } from '../packages/workflows/meta.ts'

type Ask = (question: string) => Promise<string>
export async function lookupPage(accessToken: string, request: typeof fetch = fetch, secret = '') {
  const result = await checkFacebookPage(accessToken, secret, request)
  return 'error' in result ? null : result
}

export async function promptMeta(
  ask: Ask,
  verifyToken: string,
  messengerOnly: boolean,
  notice: (text: string) => void = console.log,
  lookup = lookupPage,
) {
  async function secret(label: string, help: string, other?: string) {
    for (;;) {
      const value = (await ask(label)).trim()
      if (!value) notice(label + ' was empty. Paste the value, then press Enter.')
      else if (value === verifyToken) notice('That is the webhook verification token. ' + help)
      else if (other === value) notice('That matches the app secret. ' + help)
      else if (/^\d{1,20}$/.test(value)) notice('That looks like an ID. ' + help)
      else if (!metaToken.safeParse(value).success || /[\x00-\x1f\x7f\u200b]/.test(value))
        notice(label + ' must be a single value with 16 to 8192 characters and no spaces. ' + help)
      else return value
    }
  }
  async function account(label: string, optional: string) {
    for (;;) {
      const value = (
        await ask(label + ' (digits only' + (optional ? ', ' + optional : '') + ')')
      ).trim()
      if ((!value && optional) || metaId.safeParse(value).success) return value
      notice(label + ' needs 1 to 32 digits. Omit labels, spaces and links.')
    }
  }
  const appSecret = await secret('Meta app secret', 'Use App settings > Basic > App secret > Show.')
  let page = await account(
    'Facebook Page ID',
    'press Enter to look up the Page with your token at Meta',
  )
  let accessToken = ''
  for (;;) {
    accessToken = await secret(
      'Page access token',
      'Use the token from Messenger API Settings for your Facebook Page.',
      appSecret,
    )
    if (page) break
    const info = await lookup(accessToken, fetch, appSecret)
    if (info) {
      const name = info.name.replace(/[\p{Cc}\p{Cf}]/gu, ' ').slice(0, 100)
      if (
        (
          await ask(
            'Use Facebook Page ' +
              name +
              ' (' +
              info.id +
              ')? Type YES to confirm, or press Enter to retry.',
          )
        )
          .trim()
          .toUpperCase() === 'YES'
      ) {
        page = info.id
        break
      }
    } else
      notice('Could not confirm a Facebook Page with Meta. Check the Page token and connection.')
    if (
      (await ask('Press Enter to retry the Page token, or type ID to enter the Page ID manually.'))
        .trim()
        .toUpperCase() === 'ID'
    ) {
      page = await account('Facebook Page ID', '')
      break
    }
  }
  const ig = messengerOnly
    ? ''
    : await account('Instagram professional account ID', 'leave blank to skip')
  const instagram = ig
    ? (await ask('Using Instagram Login instead of a linked Page? Type YES for Instagram Login.'))
        .trim()
        .toUpperCase() === 'YES'
      ? {
          account: ig,
          accessToken: await secret(
            'Instagram user access token',
            'Use the token for your Instagram professional account.',
            appSecret,
          ),
        }
      : { account: ig, linked: true as const }
    : undefined
  return { appSecret, messenger: { account: page, accessToken }, instagram }
}
