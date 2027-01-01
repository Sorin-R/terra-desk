# Telephone receptionist pilot

**Off by default.** Use **Settings → Open receptionist → Practise** as the installation owner. Choose the business first. The simulator runs without Twilio and uses fictional text. It sends the example to your Desk server and saves no call, task or setting.

## Try it in five minutes

1. Leave **After hours** selected. Try “Could I get a quote for a garden studio?” and choose **Run simulation**. The potential lead label is a suggestion for the owner to check.
2. Change speech confidence to **Unknown**. Desk should ask for a human review. Clear the callback checkbox to rehearse a refusal.
3. In Support, approve a short customer FAQ such as “Where is the studio?” with the answer “Find us in Oak and Pine Court.” Select that answer under **Approved phone answers** in the simulator, set high confidence and use its exact question. Change the question to ask for an appointment. Desk should defer to a person.
4. Choose **Open**, **Speak to the team** and **Answered**. Repeat with **Busy** and after hours. Only the latter two should offer a callback. The simulator never dials a number.

The pilot uses speech recognition on the provider test line and local rules for categories and matching. No generative model receives callers' words. Desk reads a single matching answer from the owner's selection of up to 12 current customer FAQs. Short questions, ambiguous matches, low or missing confidence and restricted topics go to human review. The support matcher compares significant words. It can miss paraphrases. Check every selected answer for suitability, personal information, promises and prices. The filters cannot recognise every sensitive phrase. An edit, expiry or withdrawal can remove an answer during a call.

## What happens on a test call

- Callers hear an automated-service disclosure and an emergency warning before the first keypad choice. This service cannot make emergency decisions. Keep a separate human route for urgent matters. Never rely on speech detection for safety.
- **0** tries the one configured team number in business hours. **2** requests a callback without speech. **1** consents to Twilio speech recognition and a temporary note. Silence at the first menu ends the call. Desk requests no recording.
- The caller can ask one short question in English. A transfer request uses the business's shared working days, holidays and opening hours in Europe/London, even when inbox response targets are switched off. Check **Refresh** for the current state. A transfer has a 15-second ring timeout and a two-minute call limit. A connected call can reach voicemail, so use an attended line without voicemail or forwarding.
- A final **1** explicitly requests a callback to the incoming number. **Callbacks** shows the request, provisional category, uncertainty, words when retained and an internal target. The target uses the normal working-minute allowance. Long waits approaching expiry are flagged due immediately. No appointment, payment, outbound callback or customer record is created.
- The owner checks the details, calls back manually and uses **Close and erase**. This also completes the generic reminder in Today. Completing Today alone leaves the callback open. Refresh the page after changes made elsewhere.

## Before any network test

Validate demand with a business that misses after-hours enquiries. Agree on a small budget, who answers and calls back, caller wording, storage, access and deletion. Document the result before enabling anything. Keep the normal telephone service separate.

**Example budget.** Two minutes of UK local incoming traffic at US$0.0100 per minute and one default speech recognition use at US$0.02 would cost about US$0.04. Add number rental, transfer minutes, applicable surcharges, taxes and any additional services. Check the current account's rates before testing. [Twilio UK voice pricing](https://www.twilio.com/en-us/voice/pricing/gb).

**Data handling.** Twilio receives call metadata before the first prompt. Review provider logs, transcription processing, data locations, retention, backups and the test participants' agreement separately. Disable provider recording and avoid request body logging. Never use real enquiries, card details or sensitive information. A caller number is a routing restriction and cannot establish identity.

Desk encrypts the configuration, temporary notes and callback details. The owner can see confirmed callback numbers. Today and any enabled task integrations can receive the generic reminder and a short reference. The pilot stores keyed call identifiers to prevent repeated actions. Pending notes expire after ten minutes and confirmed requests after seven days from call start. Closing clears the saved details earlier. Completed calls retain a replay marker for the remainder of 24 hours. The secured API sweeps expired records every 30 seconds and at startup. Offline time delays physical deletion. Audit entries, generic tasks, backups, open screens and provider records have separate lifecycles.

## Controlled provider acceptance test

Only after approval, use a separate, secured HTTPS test installation and a dedicated Twilio test subaccount with a voice-capable UK number. This step uses a real telephone network and can incur charges. It has not been verified on a carrier line.

1. Restrict destinations and set provider spending alerts. Use distinct controlled UK numbers for the incoming line, allowed caller and optional team destination. Use +44 format. Only selected geographic and mobile prefixes are accepted. Check all numbers for charges and forwarding loops.
2. In **Test line**, enter the test account SID and its Auth Token directly. Never use a main account secret. The pilot checks the default signed form POST against the exact HTTPS URL and rejects duplicate parameters. Dedicated signing keys need separate integration before production use. [Twilio webhook security](https://www.twilio.com/docs/usage/api-security-reference-guide/webhook).
3. Review every answer and tick the acknowledgement. **Enable 24-hour pilot** stores a single configuration for that business. Set the incoming voice webhook on the test number to the displayed URL using POST. Preserve the configured hostname, HTTPS and path. Do not add a query string. Desk does not buy numbers, configure Twilio or validate credentials when saved.
4. Use the allowed caller and fictional details. Check the prompts, consent, silence, one approved FAQ, unknown speech, after-hours callback and an answered and missed transfer. Check the owner queue and Today. Verify actual charges and provider logs. A webhook failure or a stale request may end a call. Check the queue before retrying. [Speech and keypad input](https://www.twilio.com/docs/voice/twiml/gather) and [transfers](https://www.twilio.com/docs/voice/twiml/dial).
5. Desk admits at most ten new calls per business in a rolling 24 hours. Reconnecting does not reset the count. Provider charges can apply even to rejected calls. **Stop pilot and remove credentials** revokes the route and clears pending notes. End active calls separately, remove the webhook at Twilio, rotate the test token, close remaining callbacks and check provider billing. Expiry does not cancel number rental.

## Local verification

Run `npm run lint`, `npm run typecheck`, `npm test` and `npm run build`. The browser spec uses a mocked owner session. The separate `tests/verify-phone.mjs` scenario expects an isolated API fixture with an owner, restricted staff, a second business, one approved fictional FAQ and a controllable calendar. It exercises signed form posts, duplicate callbacks and transfers, withdrawal and revocation without calling Twilio.
