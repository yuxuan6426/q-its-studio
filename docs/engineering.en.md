# How Q-ITS runs

[简体中文](engineering.md) · [Home](../README.en.md) · [Quick start](quickstart.en.md) · [Verification](verification.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/flow.en.dark.svg">
  <img alt="The browser runs the core experiments. A server handles shared access. A personal key connects to a provider directly." src="images/flow.en.svg" width="100%">
</picture>

## Local work

The [composer](../src/composer) represents gates, readout bases and a time grid. Each logical qubit has its own axis. Q0 is the top wire and least significant bit. State-vector predictions, sampling and the first compilation run in the browser. The editor accepts one to six wires, up to 64 beats and up to 64 logical gates. The two-qubit bench has a separate preparation limit.

The [compiler](../src/composer/compiler.ts) verifies candidate transformations up to a shared global phase. Layout, final permutation and readout order matter. A guessed connection in a broken circuit is an interpretation. Verification starts from the completed reference. Additional local compilers are optional. Use `bash scripts/isolated.sh compiler` before starting the server to install the pinned [Cqlib tools](../tools/requirements-cloud.txt) and [Qiskit tools](../tools/requirements-compiler.txt) in the runtime directory.

The [lab](../src/lab) reads archived counts, calculates comparisons and tracks accepted runs. The [portable report code](../src/pocket) bundles self-contained experiments for offline inspection. Local drafts and browser storage belong to the current origin. Export valuable material before removing a browser profile.

## Model requests

Each service is optional. [Example variables](../config/local.env.example) show the field names. The server reads its process environment. It does not load a local secret file by itself. Never use a `VITE_` prefix for a secret.

- In shared mode, set `QITS_MODEL_URL` to the versioned HTTPS base URL for chat completions. Provide `QITS_MODEL_KEY` and `QITS_MODEL_NAME` on the server. `QITS_GUIDE_MODEL` can override the guide model.
- When you ask for assistance, relevant gates, constraints, goals and recent questions can be sent to the selected service. The [arrangement endpoint](../server/copilot.mjs) checks proposals before they reach the editor. Review the difference before accepting a draft.
- With a personal key, a dedicated browser worker contacts your chosen provider over HTTPS. It must allow browser requests. List models through `/models` or enter an ID. Chat uses `/chat/completions`. The key stays in page memory and is sent to the selected provider. Local mode works without a provider.

## Quantum resources

Use `bash scripts/isolated.sh cloud` to install the optional bridge alone. Set `QITS_CLOUD_KEY` on the server for access. Local hardware use also needs a positive daily `QITS_QPU_SHOTS` setting, which defaults to zero. A separate confirmation is required for submission. The cloud adapter accepts only supported backends currently marked free by the SDK. Check provider limits and time allocations separately.

- The full-state, tensor-network, stabilizer and noisy density-matrix simulators share a simulation quota in public mode. The stabilizer path requires a compatible Clifford circuit.
- Tianyan 176 has separate hardware job and shot limits. Single-amplitude simulation shows status only because this workflow expects individual measurement outcomes.
- The [broker](../server/cloud.mjs) releases the submission process after a receipt is available. A bounded reader tracks that receipt without submitting a duplicate. Keep the ledger and receipts together across restarts. A timeout does not establish the outcome of a platform task.

## Hosting and testing

The local server defaults to `127.0.0.1:43189`. Override `QITS_PORT` if necessary. A public host needs its own HTTPS reverse proxy, trusted client address handling, persistent quota storage, server environment and explicitly enabled public mode. Inspect the [operator guide](../deploy/README.md), [template](../deploy/public.env.example) and [public policy code](../server/public.mjs). A static site can host the project introduction only.

See [Contributing](../CONTRIBUTING.md) for automated checks. The [archive inventory](../audit/archive.json) distinguishes records with counts from attempts without counts. Neither the samples nor synthetic answer checks measure learning outcomes.
