# 🥄 Clean Recipe

**Paste a recipe link. Get just the recipe — no ads, no life stories.**

A tiny phone-friendly web app that strips a recipe page down to what you actually
came for: the ingredients, the method, and the timing — laid out clean and easy to
read (and cook) from your phone.

- ✅ Check ingredients off as you go
- ✅ Tap steps to mark them done
- ✅ Optional **keep-screen-on** while cooking
- ✅ One-tap **print** for a paper copy
- ✅ Remembers your **recent recipes**
- ✅ **No ads, no tracking, no sign-up, no API key**

---

## How it works

Most recipe websites already hide a clean, machine-readable version of the recipe
inside the page (a standard called [`schema.org/Recipe`](https://schema.org/Recipe)),
in a `<script type="application/ld+json">` block. They put it there for Google and
Pinterest — this app simply reads it and throws away everything else.

So it works **without AI and without an API key**: instant, free, and private. A small
serverless function fetches the page (which also sidesteps browser security limits)
and parses that structured data.

### Supported sites (a sample)

Works on essentially any site that publishes `schema.org/Recipe`, including:

- Allrecipes, Food Network, BBC Good Food, Serious Eats, Bon Appétit, Epicurious
- NYT Cooking, King Arthur, BBC, BBC Good Food, BBC Food
- Most personal food blogs running WordPress / WP Recipe Maker / Tasty Recipes / WPRM
- Tasty, Delish, The Kitchn, Simply Recipes, Cookie and Kate, Minimalist Baker, …

## When it *won't* work

- Sites that render their recipe only with JavaScript after the page loads (rare for
  the recipe body, but happens on some app-style sites).
- Sites behind a paywall or hard login (e.g. some NYT Cooking pages).
- Sites that aggressively block automated requests (a few will return a block page).

If a recipe can't be extracted, the app tells you plainly and links to the original.

---

## Run it locally

```bash
npm install
npm test          # parser unit tests against realistic recipe HTML
```

To run the whole app (frontend + the `/api` function) locally, use Vercel's dev server:

```bash
npm install -g vercel      # one time
vercel dev                 # serves the app + function at http://localhost:3000
```

## Deploy it (free, ~2 minutes)

This project is built for [Vercel](https://vercel.com), which auto-deploys from GitHub
and hosts both the static app and the keyless serverless function together on the free
tier. Nothing secret is involved — there is **no API key to set up**.

1. Push this repo to GitHub.
2. Go to **[vercel.com/new](https://vercel.com/new)** and import the repo.
3. Accept the defaults (it auto-detects everything) and click **Deploy**.
4. Done — your live URL is ready. Add it to your phone's home screen and it behaves
   like an app.

> Prefer Netlify? It works too — point functions to `api/` (or rename to
> `netlify/functions`) and deploy. The handler in `api/recipe.js` uses Vercel-style
> `(req, res)` signatures.

---

## Project structure

```
index.html         # the phone web-app UI
styles.css         # mobile-first styling (+ print + reduced-motion)
app.js             # fetch /api, render, checkable lists, wake lock, history
api/recipe.js      # serverless function: fetch page + return clean JSON (no key)
lib/parse.js       # the recipe extractor (JSON-LD + microdata) — the brains
test/parse.test.js # parser tests
vercel.json        # deploy config + security headers
package.json
```

## Privacy

No analytics, no third-party scripts, no accounts. The only network call is to the
recipe site you paste (made by the serverless function). Successful results are cached
at the network edge for a short time so repeat views are instant.

## License

MIT — free to use, fork, and share. Pull requests welcome.
