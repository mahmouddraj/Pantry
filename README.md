# Pantry

Recipe library for Android. Meal planning and shopping list to come.

## Get the APK
First time: download `pantry.apk` from the latest release. After that, use **Check for update** in the app.

## Signing key (do this once, before installing)
Add two repository secrets (Settings → Secrets and variables → Actions):
`KEYSTORE_BASE64` and `KEYSTORE_PASSWORD`. Without them each build is signed with a new key,
so updating means uninstalling first, which deletes your recipes (back them up first).

## Roadmap
1. Recipe library and link import (done)
2. Weekly meal planner that reads the phone's calendar (done)
3. Shopping list with Coles search links (done)
4. Photo and PDF import (done)
5. Sync across devices (done)

## Sync setup
1. Create a **private** repository, for example `pantry-data`.
2. GitHub → Settings → Developer settings → Fine-grained tokens → Generate. Choose only that repository, with **Contents: Read and write**.
3. In the app on each phone: ⋮ → Sync, enter `owner/pantry-data` and the token.
4. Family: ⋮ → Invite family sends a message with the app link and an invite code. They install the app, then share the message to Pantry. Use a separate token for the family so you can delete it to remove access. The code isn't encrypted, so treat it like a password.
