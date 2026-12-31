// Usage from the repository root: node scripts/handbook/build.mjs
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { crc32, deflateRawSync } from 'node:zlib'
import assert from 'node:assert/strict'
const src = 'scripts/handbook/',
  dest = 'apps/dashboard/public/help/',
  version = '0.5.0'
const github = 'https://github.com/Sorin-R/terra-desk'
const archive = 'How-to-use-Terra-Desk-v' + version + '.zip'
const download = 'https://raw.githubusercontent.com/Sorin-R/terra-desk/main/docs/' + archive
const docker =
  'docker compose --env-file scripts/trial.env -p terra-desk-local-trial -f compose.yaml -f compose.trial.yaml'
const commands = {
  tools: ['git --version', 'docker compose version', 'docker compose ls -a'],
  download: [
    'git clone ' + github + '.git',
    'cd terra-desk',
    'git checkout --detach a4100d3d1f067ae2a8e41808c885fe30289b7e3f',
  ],
  preflight: ['bash scripts/install.sh check'],
  launch: ['bash scripts/install.sh start'],
  sample: [
    docker + ' run --rm --no-deps -T sample-inbox',
    docker + ' exec -T api node --import tsx scripts/trial-sample.ts',
  ],
  login: [docker + ' exec -T api node --import tsx apps/api/issue.ts'],
  pause: [
    docker + ' stop',
    docker + ' up -d --build --wait api worker qualifier dispatcher intake',
  ],
  vps: [
    'bash scripts/vps.sh check-install',
    'bash scripts/vps.sh install',
    'bash scripts/vps.sh status',
  ],
  tunnel: ['ssh -N -L 14320:127.0.0.1:14320 user@your-server'],
}
const references = {
  TEST: ['Stripe test payment methods', 'https://docs.stripe.com/testing'],
  FORMS: [
    'Connect Terra Forms to Terra Desk',
    'https://terraconnect.co.uk/blog/connect-terra-forms-to-terra-desk/',
  ],
}
const groups = [],
  all = new Map(),
  pictures = new Set()
for (const line of (await readFile(src + 'topics.txt', 'utf8')).trim().split(/\r?\n/)) {
  if (line.startsWith('#')) {
    const [title, summary, scope] = line.slice(1).split('|')
    groups.push({ id: 'chapter-' + (groups.length + 1), title, summary, scope, topics: [] })
    continue
  }
  const [id, title, steps, result, note, image, ref] = line.split('|')
  assert.ok(!all.has(id) && note && result && steps && title && /^[a-z0-9-]+$/.test(id), id)
  if (ref && !references[ref]) {
    await readFile('docs/' + ref + '.md')
    references[ref] = [
      ref.toLowerCase().replaceAll('_', ' ') + ' notes',
      github + '/blob/main/docs/' + ref + '.md',
    ]
  }
  const item = {
    id,
    title,
    steps: steps.split('~'),
    result,
    note,
    shot: image && image !== '-' ? 'img/' + image + '.webp' : '',
    ref: references[ref],
    num: all.size + 1,
  }
  if (item.shot) pictures.add(item.shot)
  all.set(id, item)
  groups.at(-1).topics.push(item)
}
const h = (s) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const rich = (s, md = false) =>
  (md ? s : h(s))
    .replace(/\*([^*]+)\*/g, md ? '**$1**' : '<strong>$1</strong>')
    .replace(/\[([a-z-]+)\]/g, (_, id) => {
      const target = all.get(id)
      assert.ok(target, id)
      return md
        ? '[' + target.title + '](#' + id + ')'
        : '<a href="#' + id + '">' + h(target.title) + '</a>'
    })
const count = all.size + ' topics · ' + pictures.size + ' screenshots'
const chapters = groups
  .map(
    (g, i) =>
      '<details><summary><span>' +
      String(i + 1).padStart(2, '0') +
      '</span>' +
      h(g.title) +
      '</summary>' +
      g.topics
        .map((t) => '<a href="#' + t.id + '">' + t.num + '. ' + h(t.title) + '</a>')
        .join('') +
      '</details>',
  )
  .join('')
const pic = (t) =>
  '<button class="shot" data-full="img" aria-label="Enlarge screenshot for ' +
  h(t.title) +
  '"><img loading="lazy" decoding="async" src="' +
  t.shot +
  '" alt="' +
  h(t.title) +
  ' in Terra Desk, with the relevant control outlined in orange" ' +
  (t.shot.endsWith('/mobile.webp') ? 'width="390" height="844"' : 'width="1360" height="900"') +
  '><span>Enlarge screenshot ↗</span></button>'
function render(t) {
  const commandsHTML = (commands[t.id] || [])
    .map(
      (x) =>
        '<div class="cmd"><pre><code>' +
        h(x) +
        '</code></pre><button type="button" aria-label="Copy command">Copy</button></div>',
    )
    .join('')
  return (
    '<article id="' +
    t.id +
    '"><h3><a href="#' +
    t.id +
    '"><b>' +
    String(t.num).padStart(2, '0') +
    '</b>' +
    h(t.title) +
    '</a></h3><div class="body"><div><ol>' +
    t.steps.map((s) => '<li>' + rich(s) + '</li>').join('') +
    '</ol>' +
    commandsHTML +
    '<p class="result"><b>You should see</b>' +
    rich(t.result) +
    '</p><p class="note"><b>Good to know</b>' +
    rich(t.note) +
    '</p>' +
    (t.ref
      ? '<a class="ref" href="' +
        t.ref[1] +
        '" target="_blank" rel="noreferrer">' +
        h(t.ref[0]) +
        ' ↗</a>'
      : '') +
    '</div>' +
    (t.shot ? pic(t) : '') +
    '</div></article>'
  )
}
const html = (await readFile(src + 'template.html', 'utf8'))
  .replaceAll('{{version}}', version)
  .replace('{{count}}', count)
  .replace('{{chapters}}', chapters)
  .replaceAll('{{download}}', download)
  .replace(
    '{{content}}',
    groups
      .map(
        (g, i) =>
          '<section class="chapter" id="' +
          g.id +
          '"><small>Chapter ' +
          (i + 1) +
          ' / ' +
          groups.length +
          '</small><h2>' +
          h(g.title) +
          '</h2><p>' +
          h(g.summary) +
          '</p><p class="scope">' +
          h(g.scope) +
          '</p>' +
          g.topics.map(render).join('\n') +
          '</section>',
      )
      .join('\n'),
  )
await mkdir('docs/handbook', { recursive: true })
await writeFile(dest + 'index.html', html)
const slug = (g) => g.id + '.md'
const summary =
  '# How to use Terra Desk v' +
  version +
  '\n\n' +
  count +
  ' · [Download the searchable offline ZIP](' +
  download +
  ') · [Interactive guide](https://terraconnect.co.uk/terra-desk/guide/) · [Source repository](' +
  github +
  ')\n\nExtract the whole ZIP and open **index.html**. On builds that include the guide, choose **Account → Help centre**. Orange outlines mark the control to use. The screenshots use fictional data.\n\n**First visit?** Start with [installation and sign-in](chapter-1.md), then [guided setup](chapter-3.md). The trial uses samples. Live connections, AI and Stripe need a separately configured installation.\n\n![Terra Desk overview with Unified Inbox highlighted](../../' +
  dest +
  'img/inbox.webp)\n\n## All chapters\n\n'
await writeFile(
  'docs/handbook/README.md',
  summary +
    groups
      .map((g, i) => i + 1 + '. **[' + g.title + '](' + slug(g) + ')** — ' + g.summary)
      .join('\n') +
    '\n',
)
for (const [i, g] of groups.entries()) {
  const md = (s) =>
    rich(s, true).replace(
      /\]\(#([a-z-]+)\)/g,
      (_, id) => '](' + slug(groups.find((x) => x.topics.includes(all.get(id)))) + '#' + id + ')',
    )
  const nav =
    '[All chapters](README.md)' +
    (i ? ' · [Previous](' + slug(groups[i - 1]) + ')' : '') +
    (groups[i + 1] ? ' · [Next](' + slug(groups[i + 1]) + ')' : '')
  let doc =
    '# ' +
    g.title +
    '\n\nTerra Desk v' +
    version +
    ' · ' +
    nav +
    '\n\n' +
    g.summary +
    '\n\n' +
    g.scope +
    '\n\n' +
    g.topics.map((t) => '- [' + t.title + '](#' + t.id + ')').join('\n') +
    '\n'
  for (const t of g.topics) {
    doc +=
      '\n<a name="' +
      t.id +
      '"></a>\n\n## ' +
      t.num +
      '. ' +
      t.title +
      '\n\n' +
      t.steps.map((s, j) => j + 1 + '. ' + md(s)).join('\n') +
      '\n'
    for (const command of commands[t.id] || []) doc += '\n~~~sh\n' + command + '\n~~~\n'
    if (t.shot) doc += '\n![' + t.title + ' · highlighted control](../../' + dest + t.shot + ')\n'
    doc += '\n**You should see** ' + md(t.result) + '\n\n**Good to know** ' + md(t.note) + '\n'
    if (t.ref) doc += '\n[' + t.ref[0] + '](' + t.ref[1] + ')\n'
  }
  await writeFile('docs/handbook/' + slug(g), doc + '\n---\n\n' + nav + '\n')
}
// Single-disk ZIP with fixed timestamps for byte-for-byte reproducibility.
const local = [],
  central = []
let offset = 0
for (const f of ['index.html', 'guide.css', 'guide.js', ...pictures]) {
  const raw = await readFile(dest + f),
    filename = Buffer.from(f),
    data = deflateRawSync(raw, { level: 9 })
  const header = Buffer.alloc(30)
  header.writeUInt32LE(0x04034b50)
  header.writeUInt16LE(20, 4)
  header.writeUInt16LE(8, 8)
  header.writeUInt16LE(33, 12)
  header.writeUInt32LE(crc32(raw), 14)
  header.writeUInt32LE(data.length, 18)
  header.writeUInt32LE(raw.length, 22)
  header.writeUInt16LE(filename.length, 26)
  const record = Buffer.alloc(46)
  record.writeUInt32LE(0x02014b50)
  record.writeUInt16LE(20, 4)
  header.copy(record, 6, 4)
  record.writeUInt32LE(offset, 42)
  local.push(header, filename, data)
  central.push(record, filename)
  offset += header.length + filename.length + data.length
}
const end = Buffer.alloc(22),
  index = Buffer.concat(central)
end.writeUInt32LE(0x06054b50)
end.writeUInt16LE(central.length / 2, 8)
end.writeUInt16LE(central.length / 2, 10)
end.writeUInt32LE(index.length, 12)
end.writeUInt32LE(offset, 16)
const zip = Buffer.concat([...local, index, end])
await writeFile('docs/' + archive, zip)
console.log(count, zip.length, createHash('sha256').update(zip).digest('hex'))
