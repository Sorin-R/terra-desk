import { postFixture, sendFixture } from './fixtures.ts'
const response = await postFixture()
if (!response.ok) throw Error('Local webhook failed ' + response.status)
console.log(await response.json())
await sendFixture()
console.log('Delivered one email to the GreenMail fixture inbox.')
