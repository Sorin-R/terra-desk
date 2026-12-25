const form = document.querySelector('form'),
  statusLine = form.querySelector('output'),
  submitButton = form.querySelector('button')
const submissionId = crypto.randomUUID()
form.addEventListener('submit', async (e) => {
  e.preventDefault()
  if (submitButton.disabled) return
  submitButton.disabled = true
  let timer
  const controller = new AbortController()
  try {
    const data = new FormData(form),
      answers = Object.create(null)
    for (const group of form.querySelectorAll('[data-many]'))
      if (!group.querySelector(':checked'))
        throw Error('Choose at least one option for ' + group.querySelector('legend').textContent)
    for (const input of form.querySelectorAll('[name]')) {
      const key = input.name
      if (key === 'website_check') continue
      const v = data.get(key)
      if (input.type === 'file') {
        if (!v?.size) continue
        if (v.size > 1048576) throw Error('The file is larger than 1 MB.')
        answers[key] = await new Promise((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(reader.result)
          reader.onabort = reader.onerror = () => reject(Error('Cannot open file.'))
          reader.readAsDataURL(v)
        })
      } else if (v && String(v).trim())
        answers[key] =
          input.multiple || (input.closest('fieldset') && input.type === 'checkbox')
            ? data.getAll(key)
            : String(v).trim()
    }
    statusLine.textContent = 'Sending…'
    timer = setTimeout(() => controller.abort(), 30000)
    const response = await fetch(location.pathname, {
      method: 'POST',
      credentials: 'omit',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        submissionId,
        answers,
        version: Number(form.dataset.version),
        website_check: data.get('website_check'),
      }),
    })
    const result = await response.json()
    if (!response.ok) throw Error(result.error || 'Please try again.')
    statusLine.textContent = form.dataset.success
    form.replaceChildren(statusLine)
  } catch (error) {
    statusLine.textContent = controller.signal.aborted
      ? 'Sending timed out. Please try again.'
      : error.message
    submitButton.disabled = false
  } finally {
    clearTimeout(timer)
  }
})
