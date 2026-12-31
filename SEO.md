# Search and sharing for OpenClubSpace

[Resources](https://openclubspace.org/resources/) · [Chinese resources](https://openclubspace.org/zh/resources/) · [Share images](https://openclubspace.org/resources/#open-graph) · [Engineering article](https://openclubspace.org/how-it-works/)

## Match each search to a useful page

These search terms are hypotheses. Measure impressions and clicks before drawing conclusions about demand or ranking.

| Reader and example query | Destination | What the reader can do |
| --- | --- | --- |
| Community developer looking for an open-source Clubhouse alternative, an X Spaces alternative or serverless WebRTC audio | [Project site](https://openclubspace.org/) · [Chinese](https://openclubspace.org/zh/) | Launch the app, inspect the code or self-host under MIT or Apache 2.0. |
| Friends looking for voice chat without signup or installation | [Voice app](https://openclubspace.app/) | Join the lounge or start a private room. The interface follows browser and saved language preferences. |
| Engineer investigating WebRTC latency or peer-to-peer audio relays | [Engineering article](https://openclubspace.org/how-it-works/) · [Chinese](https://openclubspace.org/zh/how-it-works/) | Compare five- and ten-second deadlines, check the source and reproduce the simulation. |
| Contributor looking for OpenClubSpace documentation or Open Graph assets | [Resources](https://openclubspace.org/resources/) · [Chinese](https://openclubspace.org/zh/resources/) | Read the article and development guides or download share images. |

## Describe the deployed app accurately

- Browsers send and mix audio over WebRTC without a central audio server. Self-hosting still requires web hosting and signaling. Network conditions and STUN affect connectivity. Keep these limits when quoting the [implementation guide](DEVELOPMENT.md).
- The open lounge supports ten people. A private room supports sixteen people with up to ten on stage. Attribute all 10,000-listener figures to the [offline simulations](lab/README.md). Include assumptions, denominators, time windows, failures and links to data.
- Keep room topics, names, invitations, diagnostics and audio out of metadata, preview images, sitemaps and analytics parameters. Describe only the public product.

## Maintain pages and links

1. The [renderer](project-pages.mjs) builds the [project homepage](public/project.html), [resources](public/resources.html) and [English](public/story-en.html) and [Chinese](public/story-zh.html) articles at startup. The [metadata template](public/metadata.html) uses each page's absolute canonical URL. Keep reciprocal `en`, `zh-Hans` and `x-default` links. English is the default. See [Google's multilingual site guide](https://developers.google.com/search/docs/specialty/international/localized-versions).
2. The [app entry](public/index.html) includes static copy and WebApplication data. Lead with immediate browser access on the app and customization on the project site. Both homepages must link directly to the [repository](https://github.com/xinbenlv/OpenClubSpace) in the first viewport in both languages. The [server](server.mjs) redirects `.com` to `.org`.
3. Link every new article from its own language's homepage or resource library. Add it to the [project sitemap](public/sitemap.xml). The [app sitemap](https://openclubspace.app/sitemap.xml) lists only the app homepage. Each domain publishes its own crawler rules. See [Google's sitemap guide](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap).

## Choose a sharing preview

For the app, `lang=zh` or `lang=en` selects the preview language. Use `card=square` or `card=wide` to select the shape. The Chinese interface shares a [Chinese square preview](https://openclubspace.app/?lang=zh&card=square) by default. The room invitation remains in the URL fragment after `#`. The recipient's interface retains its own language preference.

Without overrides, recognized WeChat and QQ requests get a Chinese square card. Other requests use `Accept-Language` and a wide card. The X image tags always point to a wide image. Some crawlers omit platform identifiers or reuse a cached preview. Verify the explicit link separately from the default URL.

When changing a headline or illustration, update the [image generator](tests/share-images.cjs) and image descriptions. Run `node tests/share-images.cjs`. Check line breaks and margins in both languages. Verify absolute [Open Graph](https://ogp.me/) and X image URLs. The library includes eight 1200 × 630 PNGs and two 800 × 800 JPEGs. Every image and description identifies the project as open source and includes the full repository address. Keep the images off the homepage download path.

## Check a release

- Follow the [development guide](DEVELOPMENT.md) to set up Bun, Node.js, Playwright and Chromium. Run `bun test tests/server.test.mjs tests/seo.test.mjs`. Start `bun server.mjs` and run `node tests/landing.cjs` and `node tests/language.cjs`. Check language switching and layouts at widths of 320, 390 and 1440 pixels.
- After deployment, disable JavaScript and visit both homepages, the articles and resource libraries. Verify HTTP status, text, language, JSON-LD, image dimensions and card previews. Check the crawler rules for [the project site](https://openclubspace.org/robots.txt) and [the app](https://openclubspace.app/robots.txt).
- Run three cold loads with fresh browser contexts on the same network at the same viewport size. Record median request count, compressed bytes, first contentful paint and time until the main action is ready. Explain the benefit of any new fonts, scripts or initial images.

## Plan future articles

Cover community integration first. Show how to link from a forum, self-host the site and customize invitations. Then cover mobile latency on the same Wi-Fi network and explain how onset timing differs from actual speaker output. Later experiments can compare backup relays, receipts and local scoring. Include steps readers can reproduce.

Maintainers with access can submit each sitemap in [Search Console](https://search.google.com/search-console), inspect URLs and track indexing. Track deployment, submission, crawling and indexing separately. Every 28 days, compare aggregate impressions, clicks and click-through rates by domain, language and topic. Check discovery and indexing first when impressions are low. When impressions are high but clicks are low, compare titles with search intent. Use recurring questions to guide examples. Keep private room activity out of reports.
