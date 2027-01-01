# Automation, commerce and calls

Terra Desk v0.6.0 · [All chapters](README.md) · [Previous](chapter-13.md)

Try a workflow with fictional data before connecting a service.

Owner · External connections are optional

- [Preview an automation](#workflow-preview)
- [Reconcile a period](#bookkeeping-period)
- [Look up an order and review a return](#order-review)
- [Practise an after-hours call](#phone-practice)
- [Plan the v0.6.0 upgrade](#upgrade-review)

<a name="workflow-preview"></a>

## 119. Preview an automation

1. Choose **Open automation** in Settings. Review an industry template or select a rule and set its delay.
2. Preview the matching work. Check the business and affected records before enabling anything. Review **Activity** afterwards.

![Preview an automation · highlighted control](../../apps/dashboard/public/help/img/rc-8.webp)

**You should see** The preview lets you check a rule without enabling it.

**Good to know** Test repeat work and reminders separately. A template does not grant new staff permissions.

[automation notes](https://github.com/Sorin-R/terra-desk/blob/main/docs/AUTOMATION.md)

<a name="bookkeeping-period"></a>

## 120. Reconcile a period

1. Open **Settings → Open commerce → Bookkeeping**. Choose the account mode and UK dates. Select **Load period**.
2. Check warnings, payments, refunds and fees before downloading the CSV. Reconcile each currency separately.

![Reconcile a period · highlighted control](../../apps/dashboard/public/help/img/rc-9.webp)

**You should see** The file separates invoice totals from cash movements.

**Good to know** The example uses fictional records. Check the selected mode. No automatic currency conversion or direct accounting sync is included.

[commerce notes](https://github.com/Sorin-R/terra-desk/blob/main/docs/COMMERCE.md)

<a name="order-review"></a>

## 121. Look up an order and review a return

1. In **Commerce**, connect a test Shopify shop with read-only access. Check the order and contact before linking it.
2. Review the returns policy and record a decision in Desk. Check any connected event subscriptions and their permissions.

**You should see** The decision stays in Desk. An operator handles changes in the shop.

**Good to know** Use a separate integration secret for each recipient. Revoke access that is no longer needed.

[commerce notes](https://github.com/Sorin-R/terra-desk/blob/main/docs/COMMERCE.md)

<a name="phone-practice"></a>

## 122. Practise an after-hours call

1. In **Settings**, select **Open receptionist**. Choose **After hours** and type a fictional question. Select **Run simulation**.
2. Try unknown speech confidence, a busy line and a caller declining a callback. Review the result before considering a test line.

![Practise an after-hours call · highlighted control](../../apps/dashboard/public/help/img/rc-10.webp)

**You should see** Practice makes no call and saves no callback. The pilot defaults to off.

**Good to know** Use only an approved test line after a separate privacy and cost review. Never rely on the pilot for emergencies or appointment confirmation.

[receptionist notes](https://github.com/Sorin-R/terra-desk/blob/main/docs/RECEPTIONIST.md)

<a name="upgrade-review"></a>

## 123. Plan the v0.6.0 upgrade

1. Record the existing project, image, keys and configuration. Pause delivery and verify a separate encrypted restore before migration.
2. Follow the operator upgrade guide. Confirm the original owner sign-in, records and payment history before reopening access.

**You should see** An operator verifies the ten new migrations. Newer installations should never offer the same release again.

**Good to know** The v0.5.0 update prompt cannot apply this schema change automatically. Keep an isolated rollback copy.

[upgrade notes](https://github.com/Sorin-R/terra-desk/blob/main/docs/UPGRADE.md)

---

[All chapters](README.md) · [Previous](chapter-13.md)
