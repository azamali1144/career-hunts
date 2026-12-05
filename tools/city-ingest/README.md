# City ingest helpers

Used to build a company sheet for a new city or area (Islamabad, Rawalpindi, Lahore, ...).

1. **Collect** – run Google Maps searches such as `software company in F-7 Islamabad` in a browser and read the result list (name, category, address, phone, website, pin location).
2. **Check sites** – open each company website and run `site-check.js` in the page. It returns
   `[final_url, title, emails[], careers_links[]]`: emails published on the home, contact and careers pages, and links to a careers page or job board. Emails are only ever taken from the site itself, never guessed.
3. **Build** – merge both into an .xlsx with Area, City, Region and Country per row (see the project files for `build_city.py`), dropping companies already in earlier sheets by website.

The resulting sheet has the same headers as the Gulberg sheet, so the existing companies importer reads it.
