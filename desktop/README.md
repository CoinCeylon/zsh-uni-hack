# CyberShield Companion

CyberShield Companion lets an approved analyst submit live events with a Midnight zero-knowledge (ZK) proof. The companion generates and stores the private device secret in the workstation's encrypted credential store. CyberShield receives the public device commitment during enrollment. A later event submission uses a proof and is sent without account credentials. Analysts who only read warnings and investigate campaigns can use the web workspace without the companion.

## First-time setup for analysts

You need an approved analyst account with first-login setup complete, an installer for your workstation, and access to a local Docker engine. A hosted CyberShield deployment must use HTTPS. On Linux, use a desktop session with a working, unlocked keyring.

### 1. Download the installer

1. Sign in to CyberShield as an analyst and open **Log event → Download CyberShield Companion**.
2. Select your operating system and processor, then download the matching installer. On a Mac, use **Apple menu → About This Mac** to check whether it has an Apple chip or an Intel processor.
3. On macOS and Linux, select **Download site configuration** and keep the `.cybershield` file for the wizard. It contains this site's frontend origin and a format version. The download is also available on Windows if the browser cannot open the companion directly.

### 2. Install and open the companion

| Platform | Installation |
| --- | --- |
| Windows x64 | Run the downloaded `.exe` installer, then open **CyberShield Companion** from the Start menu. |
| macOS | Open the matching `.dmg`, copy **CyberShield Companion** to **Applications**, then open it from there. |
| Linux x86-64 | Move the AppImage to a permanent folder, mark it executable in the file manager, then open it. If Ubuntu reports a sandbox error, follow the [Ubuntu sandbox setup](#ubuntu-chromium-sandbox-setup). |

The setup wizard opens on a new profile. If you close it before finishing, use **Open setup** in the companion tray menu.

The Windows installer already includes the compiled Midnight contract. Docker Desktop runs the required Linux containers. WSL 2 is needed if you select Docker Desktop's WSL 2 backend. On supported systems, an all-users Docker Desktop installation can use Hyper-V instead.

### 3. Connect to your CyberShield site and prepare Docker

1. On Windows, return to the download panel and select **Open companion for this site** to prefill the frontend origin. If using a `.cybershield` file, select **Open site setup file** in the wizard and choose the file you downloaded. Check that the displayed origin matches the site open in your browser. For `https://shield.example.com/workspace`, the origin is `https://shield.example.com`. A custom HTTPS port is part of the origin.
2. Select **Check Docker and prepare Midnight**. If Docker is installed but stopped, try **Start Docker**. If Docker is missing, open **Docker installation help** and follow the instructions for your platform. On Windows, use Docker Desktop in Linux container mode. Return to the wizard and select **Check Docker and prepare Midnight** again.
3. Wait for **Docker and the Midnight image are ready**. The companion pulls the pinned image if the local engine needs it. The proof server stays stopped during this step.
4. Select **Trust this site and finish**. The wizard checks the OS credential store, saves the confirmed origin, and starts the member prover. The tray should show **Member prover ready**.

### 4. Enroll this workstation

1. Return to the **Log event** page. Allow access to local services if your browser prompts you. If the page still shows a connection error, select **Check companion again**.
2. Select **Set up this device**. The companion generates the secret locally and returns a public commitment. CyberShield registers the commitment for your analyst account.
3. Confirm that the page says **This device is enrolled and the companion is ready**. The setup button disappears after enrollment. CyberShield supports one enrolled device per analyst account. Keep the companion's user-data directory intact during upgrades so the account can still use its existing credential.

### 5. Submit your first event

1. In **Log event**, enter the indicator type, threat category, sanitized indicator, and detection time. Use a public, defanged observable.
2. Select **Submit indicator**. The browser asks the local member prover on `127.0.0.1:6301` to generate a proof. The companion starts the Midnight proof server container on `127.0.0.1:6300` when proving needs it. The first proof may take longer while that container starts.
3. Check the submission receipt or **My submissions** for the result. A successful submission progresses to **Published** once processing finishes.

The companion stops and removes its container after the idle period, which defaults to two minutes, or when the companion quits. An empty `docker ps` between submissions is expected. The analyst account still uses the same enrolled device on subsequent sign-ins.

## Managed and manual deployment

1. Provision an approved Docker engine on each submitting workstation. Give the analyst's OS account access according to your endpoint policy. On Windows and macOS, arrange for the engine to be available in the analyst's session. Preload the exact image used by the companion.

   ```bash
   docker pull midnightntwrk/proof-server:9.0.2@sha256:787ef99db4b4706eb14d94ad389ca45f1c09bcdf740afecb01899bfbda63dc64
   ```

2. Install the companion package for the workstation's operating system. Supply the deployed CyberShield frontend origin as `CYBERSHIELD_ORIGIN` in the user startup environment or write a `companion.json` with the following contents in the Electron user-data directory. The origin is the full scheme, hostname, and optional port. Hosted origins use HTTPS. Development defaults are `http://localhost:3000` and `http://127.0.0.1:3000`.

   ```json
   { "origin": "https://cybershield.example.com" }
   ```

   Optional fields are `dockerExecutable` (an approved absolute CLI path if Docker is absent from the startup PATH) and `idleMs` (defaults to 120 seconds). Developer-only port overrides are available through `CYBERSHIELD_MEMBER_PORT` and `CYBERSHIELD_PROOF_PORT`. The normal web deployment expects port 6301 for the member prover.

3. Open the installed companion once to register OS sign-in startup. The Linux installer uses a per-user XDG autostart entry. Use a stable AppImage installation path. Windows and macOS use Electron login items. The tray shows whether the member prover started.

4. Sign in to CyberShield as an approved analyst and choose **Log event → Set up this device**. The companion stores the secret encrypted with the OS credential provider. Linux requires a working keyring. A previous Linux CLI enrollment is imported from its existing private credential file so the account retains its original commitment. The companion keeps its encrypted copy and leaves the original file in place for the CLI.

5. Verify that the form shows **This device is enrolled and the companion is ready**. That message requires the companion's public commitment to match the commitment held for the signed-in account. The setup button is disabled while the companion is unreachable and removed once the account is enrolled. A different workstation still sees the account's enrolled status and cannot enroll an additional credential.

Keep the Electron user-data directory intact during upgrades. Removing the credential can strand the existing enrollment. The server retains one credential per account. The companion keeps proof inputs local and the existing threat submission API still accepts the proof without account credentials.

## Build from source

From the repository root, install the Midnight SDK and companion dependencies, then package on the target platform:

```bash
npm ci --prefix contracts-midnight
npm ci --prefix desktop
npm run package --prefix desktop
```

Prepare `contracts-midnight/managed/cybershield` with Compact 0.37.0 before packaging. On Windows, compile the contract under WSL or copy the generated directory from a Linux build of the same revision. The companion build compiles the TypeScript SDK and checks that the generated artifacts match its Compact runtime before bundling them.

Build the Windows installer on Windows with `npm run package --prefix desktop -- --win nsis --x64 --publish never`. Build both Mac installers on macOS with `npm run package --prefix desktop -- --mac dmg --x64 --arm64 --publish never`. The Linux target produces an AppImage.

The [Build CyberShield Companion installers workflow](../.github/workflows/companion-installers.yml) compiles Midnight on Linux and produces Linux x86-64, Windows x64, and macOS installers. Open a pull request that changes companion code to run unsigned validation before merging. The Windows job installs the `.exe`, checks the registered setup link and bundled member prover, creates a local Windows device credential, and verifies that the web app downloads the same `.exe`. To publish installers, push a tag matching the desktop package version, such as `v0.2.0`. The workflow creates a GitHub Release with versioned assets and stable download names. Enable **Sign the Windows installer for distribution** and configure the `WIN_CSC_LINK` and `WIN_CSC_KEY_PASSWORD` repository secrets before producing a signed Windows release. Configure Developer ID signing and notarization separately for macOS distribution.

### Make installers available

Put completed files in `desktop/release/` or in the absolute directory configured as `COMPANION_RELEASE_DIR` on the frontend server. Version 0.2.0 uses these filenames.

| Platform | Filename |
| --- | --- |
| Windows x64 | `CyberShield Companion Setup 0.2.0.exe` |
| macOS Apple silicon | `CyberShield Companion-0.2.0-arm64.dmg` |
| macOS Intel | `CyberShield Companion-0.2.0-x64.dmg` |
| Linux x86-64 | `CyberShield Companion-0.2.0.AppImage` |

For a CI build, download the `companion-linux-x64` artifact for Linux or `companion-windows-x64` for Windows. Copy the AppImage or `.exe` into the frontend's release directory, or host it over HTTPS and set `COMPANION_LINUX_X64_URL` or `COMPANION_WINDOWS_X64_URL` to its direct download URL. For Linux, `COMPANION_LINUX_APPIMAGE` can instead point to an absolute local AppImage path. See the [frontend deployment guide](../frontend/README.md) for the environment variables. Update the installer version expected by `frontend/app/api/companion/route.ts` when releasing a new version.

For this GitHub repository, a deployment that can download public GitHub Release assets can use these stable URLs as its frontend environment values. Set them once, after the first release; subsequent `v<package-version>` releases replace the `latest` assets without changing the frontend configuration:

```env
COMPANION_LINUX_X64_URL=https://github.com/CoinCeylon/zsh-uni-hack/releases/latest/download/cybershield-companion-linux-x64.AppImage
COMPANION_WINDOWS_X64_URL=https://github.com/CoinCeylon/zsh-uni-hack/releases/latest/download/cybershield-companion-windows-x64.exe
COMPANION_MACOS_ARM64_URL=https://github.com/CoinCeylon/zsh-uni-hack/releases/latest/download/cybershield-companion-macos-arm64.dmg
COMPANION_MACOS_X64_URL=https://github.com/CoinCeylon/zsh-uni-hack/releases/latest/download/cybershield-companion-macos-x64.dmg
```

### Native first-time setup verification

Use a fresh analyst account and OS profile for each Windows and macOS test so an earlier enrollment cannot affect the result.

1. Choose **Join with your organization** in the web app, approve the analyst as an admin, then activate the invitation and change the initial password.
2. From **Log event → Download CyberShield Companion**, verify that the selected platform serves the matching installer and offers the site configuration.
3. Install and launch the companion. On Windows, select **Open companion for this site** and check that the wizard prefills the origin while the companion is open and after it has been quit. On macOS, import the site configuration. Confirm the displayed frontend origin, then prepare Docker and Midnight. Verify the tray reports **Member prover ready**, the member service is reachable on `127.0.0.1:6301`, and the Midnight proof server is still stopped.
4. Choose **Set up this device**. Verify the page confirms enrollment, the setup action disappears, and the companion stores the credential using Windows DPAPI or macOS Keychain.
5. Submit a test indicator. Verify the pinned Midnight container starts on demand, the anonymous intake accepts the proof, and the container stops after the idle period.
6. Sign out of the OS and back in. Confirm the companion starts at sign-in, the same workstation remains enrolled, and another enrollment is unavailable.
7. On a fresh Windows setup, verify that the wizard identifies a missing Docker CLI and opens Docker Desktop installation help. With another application listening on the member port, verify that the wizard names the port and lets you retry after releasing the port. Verify the existing listener stays running until you close it.

For an unpacked Linux build and automated checks:

```bash
npm run package --prefix desktop -- --linux dir
npm test --prefix desktop
```

## Ubuntu Chromium sandbox setup

Ubuntu systems that restrict unprivileged user namespaces may require the bundled sandbox setup. From the folder containing the downloaded AppImage, using its actual filename, run these commands. The `sudo` step requires administrator access.

```bash
chmod +x "CyberShield Companion-0.2.0.AppImage"
./"CyberShield Companion-0.2.0.AppImage" --appimage-extract
sudo bash squashfs-root/resources/setup/linux/install-ubuntu-sandbox.sh "$PWD/squashfs-root"
/opt/cybershield-companion/cybershield-companion
```

From a repository checkout with a verified unpacked release in `desktop/release/linux-unpacked`, run the repository installer from the root instead of extracting the AppImage.

```bash
sudo bash desktop/scripts/install-ubuntu-sandbox.sh
```

The installer places the package under `/opt/cybershield-companion` and allows user namespaces only for that executable path. The global namespace restriction stays enabled. Use `/opt/cybershield-companion/cybershield-companion` as the analyst's launch command, or use the existing CyberShield launcher if IT configured it to prefer the system package. Start it as the analyst without Chromium sandbox flags. Keep the existing per-user configuration and credential directory.

Check that the member prover responds on port 6301 and that the user's CyberShield autostart entry references the approved launcher. Then verify a cold-start proof from the browser. [Chromium guidance for Ubuntu AppArmor](https://chromium.googlesource.com/chromium/src/+/main/docs/security/apparmor-userns-restrictions.md)

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| **Set up this device** is disabled | Finish the wizard, confirm the companion is running, and select **Check companion again**. Check that its configured origin matches the browser address and that the browser has access to local services. |
| The account is enrolled, but the companion has no credential or shows a different one | Open CyberShield Companion using the original workstation, OS account, and companion profile. If the original credential was lost, contact the CyberShield administrator. The setup button is only available before enrollment. |
| The Docker CLI was not found on Windows | Select **Docker installation help**, install Docker Desktop for Windows, start it in Linux container mode, and select **Check Docker and prepare Midnight** again. |
| Docker does not become ready | Open Docker using the same OS account as the companion. Check `docker info` and select a local Docker context. On Windows, confirm Docker is running Linux containers. |
| The credential store is unavailable | Unlock the OS credential store and retry. On Linux, check that a supported desktop keyring is running. |
| Port `6301` is already in use | Close the other companion, standalone member prover, or application using the port, then retry in the setup wizard. Keep the original CLI credential available if migrating a prior Linux enrollment. |
| Port `6300` is already in use | Stop the other proof server before submitting. CyberShield Companion uses the container it starts on this port. |
