# PDF Split

Keep the pages you need from a PDF and download a smaller one. You can also download the pages that were left out.

Your file never leaves your browser. It is not uploaded, and this site has no account, no analytics, and no tracking. Splitting runs on your device with [pdf-lib](https://pdf-lib.js.org/) 1.17.1. Pages keep their original size and rotation. They are not turned into pictures.

Open the site: https://captainwild88.github.io/PDF-Split/

## How to use

1. Choose a PDF, or drop one on the page.
2. Enter the start page. Page 1 is the first page.
3. Enter the end page, or leave it blank to keep through the last page.
4. Click **Download these pages**. The file is named like `Report_p3-12.pdf`.
5. To save the pages you cut out, click **Download the other pages**.

Password-protected PDFs cannot be opened. Remove the password first, then try again.

## Large files

There is no size limit in the page. The whole PDF is loaded into memory, and splitting needs several times that much free memory. A phone may fail on a file that a computer can open. If the tab freezes, reloads, or runs out of memory, the file is too big for that browser. The page may sit on “Splitting your PDF…” while it works. That work stays on your device.

## Privacy

Nothing on this page sends the PDF, the page numbers, or a usage report to a server. The only network use is loading the page itself. The library is included in the site, so the PDF is not handed to anyone else.

The site is published from the `main` branch with GitHub Actions.
