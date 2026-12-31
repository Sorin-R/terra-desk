# Install and sign in

Terra Desk v0.5.0 · [All chapters](README.md) · [Next](chapter-2.md)

Start with a private trial. Use a separate installation for real enquiries.

Local trial · Docker and Git

- [Choose how to try Desk](#choose)
- [Check your computer](#tools)
- [Download the v0.5.0 source](#download)
- [Check the installation before starting](#preflight)
- [Start your local trial](#launch)
- [Load the example enquiry](#sample)
- [Get a five-minute login code](#login)
- [Stop and resume the local trial](#pause)
- [Try Desk on a Linux server](#vps)
- [Reach the server over SSH](#tunnel)
- [Prepare an HTTPS owner login](#owner)
- [Plan the move to live use](#live)

<a name="choose"></a>

## 1. Choose how to try Desk

1. Use a computer you control for the shortest route. For a private Linux server, skip to [Try Desk on a Linux server](chapter-1.md#vps).
2. In the trial, work with the sample pottery enquiry. Keep customer details out of the trial.

**You should see** You have a plan for a local trial, a server trial or an owner installation.

**Good to know** Terra Desk is MIT licensed. Hosting, mailboxes, AI and payment processing may cost extra.

<a name="tools"></a>

## 2. Check your computer

1. Install Git and Docker Desktop or Docker Engine with a current Compose plugin. Start Docker and open Bash. Windows users can use Git Bash.
2. Run the checks below. Keep port 14320 available and leave at least 5 GiB free for Docker.

~~~sh
git --version
~~~

~~~sh
docker compose version
~~~

~~~sh
docker compose ls -a
~~~

**You should see** Docker reports its version and lists projects. There should be no existing terra-desk-local-trial on this machine.

**Good to know** Compose must understand !override and !reset. If a project exists, ask its owner before starting another copy.

<a name="download"></a>

## 3. Download the v0.5.0 source

1. In an empty working folder, run the commands below one line at a time. Stop on any error.
2. Check the version in package.json. Stay inside the terra-desk folder for subsequent commands.

~~~sh
git clone https://github.com/Sorin-R/terra-desk.git
~~~

~~~sh
cd terra-desk
~~~

~~~sh
git checkout --detach a4100d3d1f067ae2a8e41808c885fe30289b7e3f
~~~

**You should see** The project includes scripts/install.sh, compose.yaml and the dashboard source.

**Good to know** The last command pins the original v0.5.0 Help centre build. Skip that command for the latest main branch with the weekly update manager. A detached HEAD notice is expected when pinning.

<a name="preflight"></a>

## 4. Check the installation before starting

1. From the project directory, run the check below.
2. If it fails, read the first error. Check Docker access, port 14320, storage and room for two temporary networks.

~~~sh
bash scripts/install.sh check
~~~

**You should see** The installer checks the host without starting a new Desk workspace.

**Good to know** This may download an image and run a temporary container. Leave existing Docker networks and volumes intact.

<a name="launch"></a>

## 5. Start your local trial

1. Run the start command below. Allow time for the first build.
2. Wait for the services to start successfully before continuing to [Load the example enquiry](chapter-1.md#sample).

~~~sh
bash scripts/install.sh start
~~~

**You should see** The local trial is running on your computer.

**Good to know** If Docker Desktop reports a startup error, resolve that before continuing. A factory reset can remove other projects.

<a name="sample"></a>

## 6. Load the example enquiry

1. On a fresh trial only, run both commands below in order.
2. Wait for the first command to complete successfully before running the second.

~~~sh
docker compose --env-file scripts/trial.env -p terra-desk-local-trial -f compose.yaml -f compose.trial.yaml run --rm --no-deps -T sample-inbox
~~~

~~~sh
docker compose --env-file scripts/trial.env -p terra-desk-local-trial -f compose.yaml -f compose.trial.yaml exec -T api node --import tsx scripts/trial-sample.ts
~~~

**You should see** A fictional inbox and sales opportunity are prepared for practice.

**Good to know** Run these once. You only need [Get a five-minute login code](chapter-1.md#login) to sign in again.

<a name="login"></a>

## 7. Get a five-minute login code

1. Run the command below in the same Bash window.
2. Open http://127.0.0.1:14320/ on this computer. Paste the single-use code within five minutes and choose **Open desk**. Use the local trial command here even if the sign-in screen suggests a VPS command.

~~~sh
docker compose --env-file scripts/trial.env -p terra-desk-local-trial -f compose.yaml -f compose.trial.yaml exec -T api node --import tsx apps/api/issue.ts
~~~

**You should see** The dashboard opens. Look for the example enquiry from Alex Morgan.

**Good to know** If the code expires, repeat only this command. Never post the code or share the terminal output.

<a name="pause"></a>

## 8. Stop and resume the local trial

1. Run the first command to stop the trial and keep its data.
2. When ready to resume, run the second command and get a fresh code using [Get a five-minute login code](chapter-1.md#login).

~~~sh
docker compose --env-file scripts/trial.env -p terra-desk-local-trial -f compose.yaml -f compose.trial.yaml stop
~~~

~~~sh
docker compose --env-file scripts/trial.env -p terra-desk-local-trial -f compose.yaml -f compose.trial.yaml up -d --build --wait api worker qualifier dispatcher intake
~~~

**You should see** The same trial records are available after restart.

**Good to know** Do not remove volumes. They contain data and keys.

<a name="vps"></a>

## 9. Try Desk on a Linux server

1. Use a dedicated Linux host with Bash, Git and Docker. Check [Check your computer](chapter-1.md#tools) and [Download the v0.5.0 source](chapter-1.md#download) on the server. Reserve project terra-desk-community-trial and loopback port 14320.
2. Run the commands below on the server as the same user. Use [Reach the server over SSH](chapter-1.md#tunnel) to open it privately.

~~~sh
bash scripts/vps.sh check-install
~~~

~~~sh
bash scripts/vps.sh install
~~~

~~~sh
bash scripts/vps.sh status
~~~

**You should see** The server reports the state of the trial services.

**Good to know** Planning HTTPS? Set your hostname before installing, as described in the server guide.

[vps notes](https://github.com/Sorin-R/terra-desk/blob/main/docs/VPS.md)

<a name="tunnel"></a>

## 10. Reach the server over SSH

1. On your own computer, replace user@your-server with your SSH destination and run the command below. Keep this window open.
2. In the server terminal run bash scripts/vps.sh login. Enter the code at http://127.0.0.1:14320/ within five minutes.

~~~sh
ssh -N -L 14320:127.0.0.1:14320 user@your-server
~~~

![Reach the server over SSH · highlighted control](../../apps/dashboard/public/help/img/tunnel.webp)

**You should see** Your browser reaches the remote trial over the private tunnel.

**Good to know** Keep the database and test mailbox private. Stop any local trial using the same port first.

[vps notes](https://github.com/Sorin-R/terra-desk/blob/main/docs/VPS.md)

<a name="owner"></a>

## 11. Prepare an HTTPS owner login

1. Before changing access, take a private backup and plan DNS, HTTPS and recovery with your operator.
2. In the private server terminal, run bash scripts/vps.sh owner. Follow the prompts for email, password and authenticator. Complete HTTPS setup in the server guide.

![Prepare an HTTPS owner login · highlighted control](../../apps/dashboard/public/help/img/owner.webp)

**You should see** The HTTPS sign-in uses your owner email, password and a fresh authenticator code.

**Good to know** Creating the owner revokes sessions and disables terminal codes. Publishing a trial still leaves live actions disabled.

[vps notes](https://github.com/Sorin-R/terra-desk/blob/main/docs/VPS.md)

<a name="live"></a>

## 12. Plan the move to live use

1. Have your operator prepare a separate private checkout, database, keys, owner and HTTPS domain. Review the example mailbox, sender rules, templates and provider callbacks.
2. Test a complete enquiry and recovery with accounts you control before inviting customers.

**You should see** Your owner dashboard uses your business identity. Verify each integration individually.

**Good to know** A live installation needs site-specific configuration. Trial data and access do not transfer automatically.

[vps notes](https://github.com/Sorin-R/terra-desk/blob/main/docs/VPS.md)

---

[All chapters](README.md) · [Next](chapter-2.md)
