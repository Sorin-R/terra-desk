import { z } from 'zod'
import type { Source, Incoming, Delivery } from '../contracts/social.ts'
const graph = 'https://graph.facebook.com/v27.0/'
const yt = 'https://www.googleapis.com/youtube/v3/'
const id = z.string().regex(/^[A-Za-z0-9_-]{1,200}$/)
const user = z.object({
  id: id.optional(),
  username: z.string().optional(),
  name: z.string().optional(),
})
const meta = z.object({
  id,
  from: user.nullish(),
  username: z.string().optional(),
  message: z.string().optional(),
  text: z.string().optional(),
  created_time: z.string().optional(),
  timestamp: z.string().optional(),
  comment_count: z.number().optional(),
  replies: z.object({ data: z.array(z.unknown()) }).optional(),
})
const video = z.object({
  id,
  snippet: z.object({
    authorDisplayName: z.string(),
    authorChannelId: z.object({ value: id }).optional(),
    textOriginal: z.string().optional(),
    textDisplay: z.string(),
    publishedAt: z.string(),
  }),
})
const thread = z.object({
  snippet: z.object({ topLevelComment: video, totalReplyCount: z.number() }),
})
const list = z.object({
  data: z.array(z.unknown()).optional(),
  items: z.array(z.unknown()).optional(),
  nextPageToken: z.string().optional(),
  paging: z
    .object({
      next: z.string().optional(),
      cursors: z.object({ after: z.string().optional() }).optional(),
    })
    .optional(),
})
type Params = Record<string, string>
async function call(url: string, token: string, body?: object) {
  const res = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  if (!res.ok) {
    await res.body?.cancel()
    throw Error('Provider rejected request')
  }
  return (await res.json()) as unknown
}
export async function readPost(s: Source, token: string) {
  const youtube = s.network === 'YouTube',
    ig = s.network === 'Instagram'
  let count = 0
  const get = (route: string, args: Params) => {
    if (++count > 80) throw Error('Sync limit reached')
    return call((youtube ? yt : graph) + route + '?' + new URLSearchParams(args), token)
  }
  async function pages(route: string, args: Params) {
    const result: unknown[] = []
    for (;;) {
      const page = list.parse(await get(route, args))
      const items = youtube ? page.items : page.data
      if (!items) throw Error('Missing comment list')
      result.push(...items)
      if (result.length > 3000) throw Error('Sync limit reached')
      if (youtube && page.nextPageToken) args.pageToken = page.nextPageToken
      else if (!youtube && page.paging?.next && page.paging.cursors?.after)
        args.after = page.paging.cursors.after
      else break
    }
    return result
  }
  let caption = '',
    url = ''
  const comments: Incoming[] = []
  if (youtube) {
    const own = z
      .object({ items: z.array(z.object({ id })) })
      .parse(await get('channels', { part: 'id', mine: 'true' }))
    const info = z
      .object({
        items: z.array(
          z.object({
            snippet: z.object({ channelId: id, title: z.string(), description: z.string() }),
          }),
        ),
      })
      .parse(await get('videos', { part: 'snippet', id: s.post })).items[0]?.snippet
    if (!own.items.some((a) => a.id === s.account) || info?.channelId !== s.account)
      throw Error('Check video owner')
    caption = info.title + ' ' + info.description
    url = 'https://www.youtube.com/watch?v=' + s.post
    function add(v: z.infer<typeof video>, parent = '') {
      const a = v.snippet
      comments.push({
        remote: v.id,
        parent,
        at: new Date(a.publishedAt).toISOString(),
        identity: a.authorChannelId?.value ?? '',
        author: a.authorDisplayName,
        body: a.textOriginal ?? a.textDisplay,
      })
    }
    for (const value of await pages('commentThreads', {
      videoId: s.post,
      part: 'snippet',
      textFormat: 'plainText',
      maxResults: '100',
    })) {
      const { topLevelComment: top, totalReplyCount } = thread.parse(value).snippet
      add(top)
      if (totalReplyCount)
        for (const child of await pages('comments', {
          parentId: top.id,
          part: 'snippet',
          textFormat: 'plainText',
          maxResults: '100',
        }))
          add(video.parse(child), top.id)
    }
  } else {
    const me = z
      .object({ id, instagram_business_account: z.object({ id }).optional() })
      .parse(await get('me', { fields: ig ? 'id,instagram_business_account' : 'id' }))
    const post = z
      .object({
        owner: user.optional(),
        from: user.optional(),
        caption: z.string().optional(),
        message: z.string().optional(),
        permalink: z.string().optional(),
        permalink_url: z.string().optional(),
      })
      .parse(
        await get(s.post, {
          fields: ig ? 'owner,caption,permalink' : 'from,message,permalink_url',
        }),
      )
    if (
      (ig ? me.instagram_business_account?.id : me.id) !== s.account ||
      (ig ? post.owner : post.from)?.id !== s.account
    )
      throw Error('Check post owner')
    caption = post.caption ?? post.message ?? ''
    const link = post.permalink ?? post.permalink_url
    if (link) {
      const u = new URL(link)
      if (
        u.protocol === 'https:' &&
        ['facebook.com', 'www.facebook.com', 'instagram.com', 'www.instagram.com'].includes(
          u.hostname,
        )
      )
        url = u.href
    }
    const fields = ig ? 'id,text,from,username,timestamp' : 'id,message,from,created_time'
    function add(v: z.infer<typeof meta>, parent = '') {
      const at = v.created_time ?? v.timestamp
      if (!at) throw Error('Missing date')
      comments.push({
        remote: v.id,
        parent,
        at: new Date(at).toISOString(),
        identity: v.from?.id ?? '',
        author: v.from?.name || v.from?.username || v.username || 'Unknown author',
        body: v.message ?? v.text ?? '',
      })
    }
    for (const value of await pages(s.post + '/comments', {
      fields: fields + (ig ? ',replies.limit(1){id}' : ',comment_count'),
      limit: '100',
      ...(ig ? {} : { filter: 'toplevel' }),
    })) {
      const top = meta.parse(value)
      add(top)
      if (ig ? top.replies?.data.length : top.comment_count)
        for (const child of await pages(top.id + (ig ? '/replies' : '/comments'), {
          fields,
          limit: '100',
        }))
          add(meta.parse(child), top.id)
    }
  }
  return { caption: caption.slice(0, 3000), url, comments }
}
export async function deliver(s: Source, token: string, m: Incoming, mode: Delivery, text: string) {
  let result: unknown
  if (mode === 'Private message') {
    if (s.network === 'YouTube') throw Error('Unavailable')
    result = await call(graph + s.account + '/messages', token, {
      recipient: { comment_id: m.remote },
      message: { text },
    })
  } else if (s.network === 'YouTube')
    result = await call(yt + 'comments?part=snippet', token, {
      snippet: { parentId: m.parent || m.remote, textOriginal: text },
    })
  else
    result = await call(
      graph + m.remote + (s.network === 'Instagram' ? '/replies' : '/comments'),
      token,
      { message: text },
    )
  z.union([z.object({ id: z.string().min(1) }), z.object({ message_id: z.string().min(1) })]).parse(
    result,
  )
}
export function wakeups(payload: unknown) {
  const data = z
    .object({
      object: z.enum(['page', 'instagram']),
      entry: z.array(
        z.object({ id, changes: z.array(z.object({ field: z.string() })).optional() }),
      ),
    })
    .safeParse(payload).data
  if (!data) return []
  return data.entry
    .filter((e) =>
      e.changes?.some((c) => c.field === (data.object === 'page' ? 'feed' : 'comments')),
    )
    .map((e) => ({ network: data.object === 'page' ? 'Facebook' : 'Instagram', account: e.id }))
}
