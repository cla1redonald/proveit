# Spec: Share your scores as a card

## What
When a Full Validation has its three scores, the results offer a "SHARE YOUR SCORE" button. It opens a panel where the user can type a short name for the idea, see the card, and share it on LinkedIn or X, copy the link, or download the image.

The card is a picture, 1200 by 630 pixels, with the ProveIt name, the idea's name if one was typed, the three scores and proveit.tools. The link opens a small public page that shows the card, so that LinkedIn and X show the card as the link's preview.

Two new addresses, which take the same details:

```
/share?d=7&v=5.5&f=6&name=Copper%20Desk             the public page
/api/share-card?d=7&v=5.5&f=6&name=Copper%20Desk    the picture
```

`d`, `v` and `f` are the Desirability, Viability and Feasibility scores. `name` is optional.

## Why
A validation ends in three scores that a product manager might want to show others, and today they can only be seen on that screen. Each shared card also shows ProveIt to people who have not seen it. This is ProveIt issue 32.

## Success Criteria
- [ ] AC1: `GET /api/share-card` with three valid scores answers 200 with a PNG that is 1200 by 630 pixels, with a name and without one. Browsers and shared caches may keep it for one day [unit]
- [ ] AC2: When a score is missing, given twice or not valid, `/api/share-card` answers 400 and the `/share` page is "not found" [unit]
- [ ] AC3: Drawing the picture makes no request to another website, whatever name the address holds. A name such as "🚀 日本", with nothing left after tidying, gives the same picture as no name [unit]
- [ ] AC4: The `/share` page's link preview has the title "ProveIt scores: Desirability 7/10, Viability 5.5/10, Feasibility 6/10" (with the link's own scores), the card as a large image at an absolute `https://proveit.tools/api/share-card` address with the same scores and name, and the image's size and text description. The page asks search engines not to index it [unit]
- [ ] AC5: The `/share` page shows the card with a text description that gives the three scores and the name if there is one, the line "These scores come from the link. ProveIt doesn't verify them.", and a "CHECK YOUR OWN IDEA" link to the home page [unit]
- [ ] AC6: Opening `/share?d=7&v=5.5&f=6&name=Copper%20Desk` in the running app shows the card, with the name "Copper Desk" and the scores 7, 5.5 and 6 readable on it [runtime]
- [ ] AC7: On `/validate`, one "SHARE YOUR SCORE" button is shown when the session's phase is "findings" or "complete" and all three scores are valid. In any other case there is none [unit]
- [ ] AC8: Pressing the button opens a panel with an empty field labelled "Idea name (optional)", the hint "Shown on the card, without emoji. Anyone with the link can see it.", the card, and "SHARE ON LINKEDIN", "SHARE ON X", "COPY LINK" and "DOWNLOAD IMAGE". The card shows a typed name once the user leaves the field. The links, the copied link and the download always use the name now in the field [unit]
- [ ] AC9: "SHARE ON LINKEDIN" opens `https://www.linkedin.com/sharing/share-offsite/` with the share link as `url`. "SHARE ON X" opens `https://x.com/intent/tweet` with the share link as `url` and as `text` "I ran Copper Desk through ProveIt: Desirability 7/10, Viability 5.5/10, Feasibility 6/10.", or "I ran my product idea through ProveIt: ..." when no name was typed. Both are ordinary links that open in a new tab [unit]
- [ ] AC10: "COPY LINK" copies the share link and then reads "LINK COPIED". If the browser refuses or has no clipboard, the panel says "Couldn't copy the link. Copy it from here:" and shows the full link as ordinary page text, not in an input. When the name changes, the button reads "COPY LINK" again and a link shown as text changes to match [unit]
- [ ] AC11: "DOWNLOAD IMAGE" downloads the card shown for the name now in the field, as `proveit-scores.png` [unit]
- [ ] AC12: A name is tidied the same way wherever it is used (the picture, the page, the links and the X text). A line break or tab counts as a space, a character that is not on the list under Constraints is removed, each run of spaces becomes one, spaces at the ends are dropped, and only the first 60 characters are kept, with no space left at the end. So "My 🚀 idea" becomes "My idea". A name with nothing left counts as no name. If an address gives the name more than once, the first is used [unit]
- [ ] AC13: No browser analytics event carries a shared idea's name. In every text value of an event, however deeply nested, a `/share` or `/api/share-card` address loses its `?` and everything after it, and the share panel and the card on the `/share` page are left out of automatic capture. PostHog's feature flags, which ProveIt does not use, are turned off, because their request also carries the first page address [unit]
- [ ] AC14: Using one of the four ways to share sends one analytics event, `score_shared`, with `method` set to `linkedin`, `x`, `copy` or `download`, and nothing else. A copy that failed sends none [unit]
- [ ] AC15: The server's error reports give the path of the failed request without its `?` and everything after it [unit]
- [ ] AC16: The privacy notice lists "Shared score cards" with the text given under Constraints, and is dated 30 December 2026 [unit]

## Decisions
- People can type a name for the idea. It is optional, and blank unless they type one, because ideas are often not public yet. Decided by Claire on 29 December 2026.
- Nothing about a shared card is stored. ProveIt keeps no validations on its server, so the link itself carries the scores and the name. This replaces the hashed id in the issue.
- Assumed: anyone can edit a link to show other scores or another name. The page says that ProveIt doesn't verify them.
- Assumed: any score can be shared, low ones too. Kill signals are not on the card, and the panel doesn't mention them.
- Assumed: the panel never suggests a name. The only text ProveIt has is the first 100 characters of what the user typed about the idea.
- LinkedIn takes only a link, so the text about the scores is written for X alone.
- Assumed: the name keeps Latin letters, numbers and common punctuation only. Drawing emoji or other alphabets would send those characters to other companies' servers each time, and the card would fail or show boxes when they did not answer.
- Assumed: the card uses the image tool's built-in font. The site's heading font is stored in a format the tool cannot read.

## Constraints
- A valid score is a number from 1 to 10 with at most one decimal place. It is shown as it is: 7 as "7/10" and 5.5 as "5.5/10".
- The characters a name keeps, after Unicode normalisation to NFC: the space, U+0021 to U+007E, U+00A1 to U+017F except U+00AD, U+0114, U+0115, U+012C, U+012D, U+0138, U+013F, U+0140, U+0149, U+014E, U+014F and U+017F, and also ‘ ’ “ ” – — … • € ™ Ș ș Ț ț. The image tool's built-in font can draw all of these by itself.
- Share links always start with `https://proveit.tools/share?`, wherever the app is running. The card in the panel, the card on the `/share` page and the download come from the app's own address.
- The card: dark background `#111a24`, text `#faf6f1`, accent `#c4956a`. "ProveIt" is at the top left and "FULL VALIDATION" at the top right. Below them is the name in large letters, or "How my idea scored" when there is none. Under a thin line are three equal columns headed DESIRABILITY, VIABILITY and FEASIBILITY, each with its score in very large figures and a smaller "/10" on the same baseline. "proveit.tools" is at the bottom left. A name of 60 wide letters with no spaces wraps and covers nothing.
- The browser tab's title of the `/share` page is "Shared scores — ProveIt", without the name, because analytics records it.
- The name in the field is not saved with the session.
- The button is in the results, near "DOWNLOAD SUMMARY", at every screen size. The panel works with a keyboard, and can be closed by pressing the button again.
- The new screens use the site's existing styles and look right on a phone.
- The privacy notice gets one more item in "What ProveIt collects", after "Ideas and conversations". Heading: "Shared score cards:". Text: "if you open the share panel, your three scores, and the idea name if you type one, are sent to ProveIt's server to draw the card. A share link holds the same details, and anyone with the link can see them. ProveIt does not save them, but they can appear in its hosting provider's logs, and browsers, the hosting provider and sites where the link is posted may keep a copy of the card."
- This is true today and stays true: "DOWNLOAD SUMMARY" and the scores beside the chat work as they do now, and analytics stays off until the visitor allows it.
- No new dependency, no database, and no change to the security headers.

## Out of Scope
- Sharing a Fast Check.
- Kill signals, evidence or any chat text on the card or the page.
- Link previews for the rest of the site.
- Checking that a shared link's scores are real.
- The command-line plugin.
