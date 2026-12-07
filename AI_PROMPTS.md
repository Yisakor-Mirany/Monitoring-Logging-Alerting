# AI Prompts and Collaboration Log

This file records how AI was used in this assignment, as required by the course's academic-integrity expectations.

## AI tool

| Item | Value |
|---|---|
| AI tool | **Claude** (Anthropic), used through Claude Code |
| Assignment | Week 08 – Monitoring, Logging & Alerting |
| Repository | `Yisakor-Mirany/Monitoring-Logging-Alerting` |

## The AI's role: initial draft

From a single detailed prompt (reproduced below), the AI generated the initial version of the project:

* the Node.js/Express application with Pino logging middleware, correlation IDs and prom-client metrics;
* the web dashboard (HTML/CSS/vanilla JavaScript);
* the Dockerfiles, `docker-compose.yml`, `.env.example`, `.gitignore`, `.dockerignore` and `.gitattributes`;
* the Prometheus, alert-rule, Alertmanager and Grafana provisioning files and the dashboard JSON;
* the local Alertmanager webhook receiver;
* the Bash and PowerShell traffic scripts;
* the automated tests (application tests, receiver tests and promtool alert-rule tests);
* `README.md` and the templates for this file, `TELEMETRY_AUDIT.md` and `QA_CHECKLIST.md`.

While generating the draft, the AI also ran a set of checks in its own Linux sandbox. They are listed in
`README.md` → *QA summary*, separately from anything the student has verified. The AI did not run the PowerShell
scripts or test on Docker Desktop.

## The student's role: audit, testing, correction and verification

The student is responsible for:

* reading and understanding every generated file before submitting it;
* running the stack on their own machine with `docker compose up -d --build`;
* running each test in `QA_CHECKLIST.md` and recording **actual** results and evidence;
* auditing the telemetry design with `TELEMETRY_AUDIT.md`, and recording any issues found and how they were
  corrected and verified;
* correcting anything that does not work or does not meet the assignment requirements;
* recording every follow-up prompt below.

> Student actions are recorded by the student only. This file does not claim any student action that has not
> happened.

| Date | Student action (audit / test / correction / verification) | Outcome |
|---|---|---|
| _pending_ | _pending_ | _pending_ |

---

## Initial prompt

> Paste the exact initial prompt you gave the AI below (unchanged).

```text
<PASTE THE EXACT INITIAL PROMPT HERE>
```

---

## Follow-up prompts

Record each real follow-up prompt in order. Do not add prompts that were not actually sent.

### Follow-up 1

* **Date:** _pending_
* **Prompt:**

  ```text
  <paste prompt>
  ```

* **Why it was needed:** _pending_
* **What changed as a result:** _pending_
* **How the change was verified:** _pending_

<!-- Copy the "Follow-up N" block for each additional prompt. -->
