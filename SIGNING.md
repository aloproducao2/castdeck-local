# Windows code signing — CastDeck Local

CastDeck is **AGPL-3.0-or-later** open-source software. Public Windows builds are intended to be signed through
the free [SignPath Foundation](https://signpath.org/) program for open-source projects.

> **Status (2.0.91):** the Windows binaries published so far are **not signed yet**. The signing workflow is
> prepared, but SignPath onboarding and the GitHub repository variables/secrets still need to be completed.
> Unsigned builds can be blocked by **Windows 11 Smart App Control** with the message
> “O controle inteligente de aplicativos bloqueou um aplicativo que pode não ser seguro”.

## Why signing is required

Windows Smart App Control (SAC) trusts software only when Microsoft app intelligence classifies it as safe,
or when every executable is signed with a certificate issued by a CA in the **Microsoft Trusted Root
Program**. A self-signed certificate is not enough and must not be used for public releases.

The complete Windows package must be signed, including:

- the portable launcher `CastDeck.exe`;
- the embedded server executable that the launcher extracts and runs;
- the installer `CastDeck-Setup-*.exe` and uninstaller;
- helper executables such as `castdeck-ndi.exe` and capture probes.

## SignPath Foundation setup

1. Apply at **https://signpath.org/apply** using the public repository
   `https://github.com/aloproducao2/castdeck-local` (AGPL-3.0-or-later) and the GitHub Actions build.
2. Install the **SignPath GitHub App** for the repository.
3. Create a SignPath project (for example `castdeck`), a signing policy and an artifact configuration for
   the Windows `.exe` files.
4. Add these GitHub repository variables (Settings → Secrets and variables → Actions):
   - `SIGNPATH_ORGANIZATION_ID`
   - `SIGNPATH_PROJECT_SLUG`
   - `SIGNPATH_POLICY_SLUG`
   - `SIGNPATH_ARTIFACT_CONFIG`
5. Add the repository secret `SIGNPATH_API_TOKEN` with submitter permission.
6. Run `.github/workflows/sign-windows.yml` with `release_tag=vX.Y.Z`, review/approve the request in
   SignPath, and upload the signed binaries over the release assets.

Signing requests require manual approval by the project owner. A GitHub-hosted runner and an artifact
uploaded by the workflow are mandatory for OSS signing.

## Local signing with a PFX certificate

When a production PFX is available, the local build signs the server before embedding and the final
launcher and installer automatically:

```powershell
$env:CASTDECK_SIGN_PFX = 'C:\certs\castdeck.pfx'
$env:CASTDECK_SIGN_PASSWORD = '...'
node build/sign.mjs --check
node build/build-exe.mjs --targets win-x64
node build/build-installer.mjs
```

Verify a signed file with:

```powershell
node build/sign.mjs --verify .\dist\CastDeck.exe
Get-AuthenticodeSignature .\dist\CastDeck.exe | Format-List Status,SignerCertificate,TimeStamperCertificate
```

The status must be **Valid** and the signer must be a publicly trusted code-signing CA.

## Temporary workaround for one PC

If you only need to run this build on your own machine:

1. Windows Security → **App & browser control** → **Smart App Control** → **Settings** → **Off**
   (turning SAC off normally cannot be undone without resetting/reinstalling Windows).
2. For SmartScreen downloads with a “Run anyway” option: right-click the `.exe` → Properties →
   **Unblock**, then choose “More info → Run anyway”.

Do not disable the whole antivirus or add broad Defender exclusions. Do not distribute self-signed or
test-signed builds as official releases.

## License and source

The CastDeck name, logo and brand are reserved (see `TRADEMARK.md`); the code is AGPL-3.0-or-later. The source of
each signed binary is the exact commit and tag listed on its release (`vX.Y.Z`) and in the source ZIP.
