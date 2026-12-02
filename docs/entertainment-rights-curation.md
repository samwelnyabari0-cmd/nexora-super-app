# Nexora entertainment rights curation

The public catalog is intentionally limited to titles whose exact audiovisual work, source publisher, playback method and commercial license have been reviewed. Free-to-view metadata or a public video URL is not proof that Nexora may stream the work.

## Initial verified open-film collection

The seed migration adds the following complete short films from Blender Foundation and one complete episode from its Caminandes series. These are short-form works, not feature-length movies. They are published under Creative Commons Attribution licenses that permit commercial reuse when the required attribution is supplied. Original hosted versions are embedded; the original credits remain part of playback.

| Title | Type | Runtime | License | Rights evidence |
|---|---|---:|---|---|
| Big Buck Bunny (2008) | Short film | 9:56 | CC BY 3.0 | https://peach.blender.org/about/ |
| Tears of Steel (2012) | Short film | 12:14 | CC BY 3.0 | https://mango.blender.org/about/ |
| Cosmos Laundromat: First Cycle (2015) | Short film / pilot | 12:10 | CC BY 3.0 | https://gooseberry.blender.org/license/ |
| Sintel (2010) | Short film | 14:48 | CC BY 3.0 | https://durian.blender.org/sharing/ |
| Caminandes: Llama Drama (2013) | Series episode S1 E1 | 1:30 | CC BY 3.0 | https://commons.wikimedia.org/wiki/File:Caminandes-_Llama_Drama_-_Short_Movie.ogv |
| Caminandes: Gran Dillama (2013) | Series episode S1 E2 | 2:26 | CC BY-SA 3.0 | https://commons.wikimedia.org/wiki/File:Caminandes_-_Gran_Dillama_-_Blender_Foundation%27s_new_Open_Movie.webm |
| Caminandes: Llamigos (2016) | Series episode S1 E3 | 2:30 | CC BY 3.0 | https://commons.wikimedia.org/wiki/File:Caminandes_3_-_Llamigos_-_Blender_Animated_Short.webm |

The YouTube embeds point to original creator or Blender Foundation uploads documented by the rights-evidence pages. Sintel's official Durian page explicitly permits commercial reuse under CC BY 3.0 and requires retaining the complete credits scroll. Gran Dillama is CC BY-SA 3.0; Nexora embeds the original unmodified upload and does not adapt the film. Nexora does not download, mirror, re-encode, or remove the original credits. The player displays the required attribution and links to the source and license. YouTube's own player and monetization controls remain in place.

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

The application roles can read only published, commercially cleared titles. Catalog writes are deliberately not granted to anonymous or authenticated app users. Trusted administrators can save drafts in Nexora Admin → Entertainment Catalogue; only a Super Admin can publish after confirming the rights review. Each create/update is audit-logged.

## Required fields

Every published title must include:
- `title`, `content_type`, and a truthful synopsis/runtime.
- HTTPS playback and provider URLs, plus HTTPS license and rights-evidence URLs.
- Exact license name and canonical license URL.
- Non-empty `attribution_text` visible beside the player.
- `commercial_use_allowed = true` and non-null `rights_verified_at`.
- `is_published = true` only after the checks above are complete.

For an episode, also provide `series_title`, `season_number`, and `episode_number`. The initial collection now includes four complete short films and all three Caminandes episodes. These are not feature-length movies. Feature-length titles will be added only after title-by-title commercial rights and stream availability checks.
