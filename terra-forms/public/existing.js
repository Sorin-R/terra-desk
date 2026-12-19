// Existing forms keep their labels, validation and CSS. Install after the form element.
;(() => {
  const script = document.currentScript
  const form = document.querySelector(script.dataset.selector)
  if (!(form instanceof HTMLFormElement))
    throw Error('Terra Forms could not find the website form.')
  if (form.hasAttribute('data-terra-bound')) return
  form.setAttribute('data-terra-bound', '')
  const fields = JSON.parse(script.dataset.fields)
  const url = script.dataset.endpoint
  const statusLine = document.createElement('output')
  statusLine.setAttribute('role', 'status')
  form.after(statusLine)
  let pending = false,
    id
  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    if (pending) return
    pending = true
    try {
      const data = new FormData(form),
        answers = Object.create(null)
      for (const [key, name, type] of fields) {
        const items = data.getAll(name)
        const v = items[0]
        if (!v) continue
        if (type === 'file') {
          if (!(v instanceof File) || !v.size) continue
          if (v.size > 1048576) throw Error('The file is larger than 1 MB.')
          answers[key] = await new Promise((resolve, reject) => {
            const reader = new FileReader()
            reader.onload = () => resolve(reader.result)
            reader.onerror = () => reject(Error('Cannot open file.'))
            reader.readAsDataURL(v)
          })
        } else if (String(v).trim())
          answers[key] =
            type === 'checks' || type === 'multiple'
              ? items
              : type === 'checkbox'
                ? 'yes'
                : String(v).trim()
      }
      statusLine.textContent = 'Sending…'
      id ??= crypto.randomUUID()
      const res = await fetch(url, {
        method: 'POST',
        credentials: 'omit',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ submissionId: id, answers }),
      })
      const result = await res.json()
      if (!res.ok) throw Error(result.error || 'Please try again.')
      HTMLFormElement.prototype.reset.call(form)
      id = undefined
      statusLine.textContent = script.dataset.success
    } catch (error) {
      statusLine.textContent = error.message
    } finally {
      pending = false
    }
  })
})()
