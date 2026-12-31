const $ = (s) => document.querySelector(s),
  list = (s) => [...document.querySelectorAll(s)]
const search = $('#find'),
  counter = $('#counter'),
  initial = counter.textContent
const topics = list('article').map((el) => [
  el,
  (el.closest('section').querySelector('h2').textContent + ' ' + el.innerText).toLowerCase(),
])
const links = list('details a')
function filter() {
  const words = search.value.toLowerCase().trim().split(/\s+/).filter(Boolean)
  let n = 0
  for (const [a, text] of topics) {
    a.hidden = !words.every((w) => text.includes(w))
    if (!a.hidden) n++
  }
  for (const chapter of list('.chapter'))
    chapter.hidden = !chapter.querySelector('article:not([hidden])')
  for (const el of list('.intro,.explain')) el.hidden = words.length > 0
  $('#clear').hidden = !words.length
  $('#empty').hidden = n !== 0
  counter.textContent = words.length ? n + ' matching ' + (n === 1 ? 'topic' : 'topics') : initial
}
search.addEventListener('input', () => {
  filter()
  window.scrollTo(0, 0)
})
function clearSearch() {
  search.value = ''
  filter()
}
function active() {
  const id = location.hash || '#top'
  for (const l of links) {
    if (l.hash === id) {
      l.setAttribute('aria-current', 'location')
      l.closest('details').open = true
    } else l.removeAttribute('aria-current')
  }
}
addEventListener('hashchange', () => {
  if (search.value) {
    clearSearch()
    document.getElementById(location.hash.slice(1))?.scrollIntoView()
  }
  active()
})
active()
const menu = $('#chapters')
list('nav details').forEach((el, i) => {
  const option = document.createElement('option')
  option.textContent = i + 1 + '. ' + el.querySelector('summary').lastChild.textContent
  option.value = 'chapter-' + (i + 1)
  menu.append(option)
})
menu.addEventListener('change', () => {
  clearSearch()
  const id = menu.value
  menu.selectedIndex = 0
  location.hash = id
  document.getElementById(id)?.scrollIntoView()
})
if (location.protocol === 'file:') $('.zip').hidden = true
const modal = $('dialog'),
  viewer = $('.image'),
  image = $('.image img')
function zoom() {
  const full = viewer.classList.toggle('full')
  $('#zoom').textContent = full ? 'Fit to screen' : 'Actual size'
}
document.addEventListener('click', async (e) => {
  if (e.target.closest('a[href^="#"]') && search.value) clearSearch()
  const shot = e.target.closest('.shot')
  if (shot) {
    const thumb = shot.querySelector('img')
    $('#caption').textContent = shot.closest('article').querySelector('h3').innerText
    image.src = thumb.src
    image.alt = thumb.alt
    viewer.classList.remove('full')
    $('#zoom').textContent = 'Actual size'
    modal.showModal()
    viewer.scrollTo(0, 0)
  }
  if (e.target === modal || e.target.id === 'close') modal.close()
  if (e.target === image || e.target.id === 'zoom') zoom()
  const btn = e.target.closest('.cmd button')
  if (btn) {
    const code = btn.previousElementSibling
    try {
      await navigator.clipboard.writeText(code.textContent)
      btn.textContent = 'Copied'
    } catch {
      const range = document.createRange()
      range.selectNodeContents(code)
      const sel = getSelection()
      sel.removeAllRanges()
      sel.addRange(range)
      btn.textContent = 'Copy selection'
    }
    setTimeout(() => {
      btn.textContent = 'Copy'
    }, 2400)
  }
})
document.addEventListener('keydown', (e) => {
  if (
    e.key === '/' &&
    !modal.open &&
    !e.ctrlKey &&
    !e.metaKey &&
    document.activeElement !== search
  ) {
    e.preventDefault()
    search.focus()
  }
  if (e.key === 'Escape' && document.activeElement === search) clearSearch()
})
