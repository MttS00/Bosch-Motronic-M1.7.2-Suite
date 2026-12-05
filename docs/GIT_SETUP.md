# Creating the Git project

This delivery contains a prepared source tree and a separate private archive. It does not create an account, remote repository, remote push or release.

## Local repository

Extract MappaB16-Git into a new directory. From a terminal in that directory:

```sh
git init
git branch -M main
git status --short
git add .
git diff --cached --stat
git diff --cached --name-only
```

Review the staged paths. Firmware BINs, Api32 runtime files, diagnostic PRGs/IPOs, raw traces and private directories are ignored. The project-generated checksum DLL under the XDF research snapshot is intentionally included.

If Git has no author configured, set your own details before committing:

```sh
git config user.name "Your name"
git config user.email "Your Git email"
git commit -m "Document verified M43 internal ROM extraction and preserve research tools"
```

No author email or hosting account has been invented for you.

## Remote repository

Create an empty repository in your chosen Git service, then use its exact URL:

```sh
git remote add origin YOUR_REPOSITORY_URL
git push -u origin main
```

Replace the placeholder; it is not an executable URL. Repository name suggestion: **mappa-b16**. Description suggestion: **BMW M43B16 / Bosch M1.7.2 research, verified ADS internal-ROM extraction and SW914 XDF tooling.**

## Private originals

Keep MappaB16-Private-Archive outside the Git working tree, or under the ignored `local-only/` directory. Its README and MANIFEST inventory every original included. It contains third-party software and vehicle firmware whose redistribution is not licensed by the root MIT license.

If you deliberately want to version selected original artifacts in a private repository, review their provenance and permissions first, then change the policy explicitly. The current `.gitignore` is designed to avoid accidentally including them in the first public commit. A private Git host is a sharing destination, not a change to third-party licensing.

The private manifest records SHA-256 values; it is not necessary to force-add raw ECU binaries to make the experiment reproducible. Other owners should acquire their own licensed runtime and ECU reads.

## Releases and continuation

Suggested first documentation tag after your initial commit:

```sh
git tag -a docs-v1.0.0 -m "Verified ADS extraction documentation and source archive"
git push origin docs-v1.0.0
```

This repository-level documentation version is separate from English reader v1.3 (hardware-tested predecessor v1.2), patch test v1, Python prototype v0.5 and XDF v9. Keep those identifiers separate in future releases.
