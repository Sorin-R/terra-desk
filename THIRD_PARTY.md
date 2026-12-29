# Third-party software

The MIT licence in this repository covers Terra Desk's original code. Dependencies are resolved at installation from [the npm lockfile](package-lock.json) and the Docker image references in [Compose](compose.yaml). Their licences and service terms remain separate. Keep the required notices with any redistributed builds.

The dashboard uses React, Lucide icons and Inter. Inter is distributed under the SIL Open Font License 1.1. Server components include Fastify, PostgreSQL, Drizzle, pg-boss, Nodemailer and ImapFlow. The local mail fixtures use Mailpit and GreenMail.

The Claude Agent SDK has its own [licence and usage terms](https://www.npmjs.com/package/@anthropic-ai/claude-agent-sdk). Its presence in the dependency list does not grant an MIT licence to the SDK or access to a hosted AI service. Review the installed dependency licences before redistributing binaries or images. External providers require separate accounts for live use.

The optional billing integration uses the MIT-licensed Stripe Node SDK. [Licence and copyright notice](https://github.com/stripe/stripe-node/blob/v23.4.0/LICENSE).
