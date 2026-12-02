# Nexora entertainment rights curation

The public catalog is intentionally limited to titles whose exact audiovisual work, source publisher, playback method and commercial license have been reviewed. Free-to-view metadata or a public video URL is not proof that Nexora may stream the work.

## Initial verified open-film collection

The seed migration adds the following complete short films from Blender Foundation and one complete episode from its Caminandes series. These are short-form works, not feature-length movies. They are published under Creative Commons Attribution licenses that permit commercial reuse when the required attribution is supplied. Original hosted versions are embedded; the original credits remain part of playback.

| Title | Type | Runtime | License | Rights evidence |
|---|---|---:|---|---|
| Big Buck Bunny (2008) | Short film | 9:56 | CC BY 3.0 | https://peach.blender.org/about/ |
| Tears of Steel (2012) | Short film | 12:00 | CC BY 3.0 | https://mango.blender.org/about/ |
| Cosmos Laundromat: First Cycle (2015) | Short film / pilot | 10:00 | CC BY 3.0 | https://gooseberry.blender.org/license/ |
| Caminandes: Llamigos (2016) | Series episode | 2:30 | CC BY 3.0 | https://commons.wikimedia.org/wiki/File:Caminandes_3_-_Llamigos_-_Blender_Animated_Short.webm |

The YouTube embeds point to the Blender/Blender Foundation official uploads for the first three films and the original Blender upload documented by Wikimedia Commons for Llamigos. Nexora does not download, mirror, re-encode, or remove the original credits. The player displays the required attribution and links to the source and license. YouTube's own player and monetization controls remain in place.

## Required review for every additional title

Before inserting a title into `public.licensed_entertainment`, a trusted operator must:

1. Confirm the uploader or distributor controls the audiovisual rights for the exact film or episode.
2. Confirm the license or written permission explicitly allows commercial use, online streaming/embedding, and the territories where Nexora is available.
3. Exclude any license marked NonCommercial (NC), and record the exact license version and canonical license URL.
4. Keep a durable rights-evidence URL, such as the creator's signed distribution permission or the original license page for the exact work.
5. Confirm the provider permits the intended player/embed and that the playback URL is HTTPS.
6. Record a human-readable attribution line and preserve any required original credit roll.
7. Set `commercial_use_allowed = true`, record `rights_verified_at`, and only then set `is_published = true`.

A public-domain determination must be checked for the territories in which Nexora operates; do not infer worldwide public-domain status from a title's age or a US-only determination. Library of Congress items require item-level rights review; the collection-wide statement is not enough to approve an individual film for worldwide commercial streaming.

## Publishing access

The application roles can read only published, commercially cleared titles. Catalog writes are deliberately not granted to anonymous or authenticated app users. A trusted operator can add or update reviewed rows through the Supabase SQL editor or a protected administrative process.

## Required fields

Every published title must include:
- `title`, `content_type`, and a truthful synopsis/runtime.
- HTTPS playback and provider URLs, plus HTTPS license and rights-evidence URLs.
- Exact license name and canonical license URL.
- Non-empty `attribution_text` visible beside the player.
- `commercial_use_allowed = true` and non-null `rights_verified_at`.
- `is_published = true` only after the checks above are complete.

For an episode, also provide `series_title`, `season_number`, and `episode_number`. The seed collection is deliberately small; feature-length movies and more episode series will be added only after title-by-title rights and stream availability checks.
