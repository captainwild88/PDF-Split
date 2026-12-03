# PDF Split

Keep the pages you need from a PDF and download a smaller one. You can also download the pages that were left out.

You can choose an EPUB as well. The page turns it into a PDF in your browser, then you can download that PDF or split it the same way.

Your file never leaves your browser. It is not uploaded, and this site has no account, no analytics, and no tracking. PDF pages are copied with [pdf-lib](https://pdf-lib.js.org/) 1.17.1, so a PDF keeps its original page size and rotation. Those pages are not turned into pictures. EPUB files are unzipped in the browser with [fflate](https://github.com/101arrowz/fflate).

Open the site: https://captainwild88.github.io/PDF-Split/

## How to use

1. Choose a PDF or an EPUB, or drop one on the page.
2. For an EPUB, wait until it becomes a PDF, then click **Download the whole PDF** if you want all of it.
3. Enter the start page. Page 1 is the first page. For a long book, this is often something like 200.
4. Enter the end page, or leave it blank to keep through the last page.
5. Click **Download these pages**. The file is named like `Report_p200-400.pdf`.
6. To save the pages you cut out, click **Download the other pages**.
7. To edit the words in Word or Google Docs, click **Download as Word (.docx)**. Leave Start blank for the whole PDF, or set a page range first.

Password-protected PDFs cannot be opened. Remove the password first, then try again.

## Word files

**Download as Word** builds an editable `.docx` in your browser. Leave Start blank for the whole PDF, or set a page range. The PDF is not uploaded.

The Word file stays as close as a flowing document can:

- Words stay in reading order and are joined into paragraphs, not one line per visual line.
- Bold, italic, size, colour, and a matching common font (for example Helvetica becomes Calibri, Times becomes Times New Roman).
- Headings when the type is clearly larger. Centred and right-aligned lines stay aligned. Extra space between paragraphs is kept. Bullets and simple numbered lines become lists.
- Pictures embedded in the PDF are included, in reading order, at about their original size.
- Each Word section uses that PDF page’s size and margins, with a break between pages.
- A two-column page is read down the left column, then the right. Rows that line up like a grid become a table.

What still will not match:

- Exact placement. Text stays in normal paragraphs so you can edit it in Word or Google Docs. It is not a stack of text boxes.
- Columns that are more complicated than two, rotated text, and most decorative rules.
- A running header or a page number may appear as its own short paragraph.
- Scanned pages. If the PDF is only a picture of the paper, there is no text layer to edit. The page tells you that instead of downloading a blank file.

Text and pictures are read with [PDF.js](https://mozilla.github.io/pdf.js/) 4.10.38, which is included in the site. The Word file is built on your device.

## EPUB files

An EPUB becomes a simple reading copy, not a match of a printed book or of the publisher's PDF.

- Chapters and headings stay in order. The words stay real text, so you can still split that PDF by page.
- The original fonts, columns, headers, and exact page breaks are not kept. Pages are letter size, with a page number at the bottom. Those numbers are the pages you type into Start and End.
- JPEG and PNG pictures stored inside the EPUB are included when they fit. SVG drawings are left out. Pictures that only live on the web are left out, because this page does not fetch them.
- Emoji and letters the built-in font cannot draw (including many non-Latin scripts) are left out. English text, accents, and normal punctuation are kept.
- Protected EPUBs cannot be converted. That includes DRM, Adobe's lock, and Apple FairPlay. You will see a clear message instead of a broken download.

A PDF that was made for print still splits more faithfully, because those pages are copied as they are. An EPUB is reflowed into new pages first.

## Large files

A text book of about 400 pages is a normal file for this page. While a PDF is split, the status shows "Copying page … of …". While it is turned into Word, the status shows "Reading page … for Word…". The whole file is still held in memory, and splitting needs several times that much free memory. A phone may fail on a picture-heavy file that a computer can open. If the tab freezes, reloads, or runs out of memory, the file is too big for that browser. The work stays on your device.

## Privacy

Nothing on this page sends the file, the page numbers, or a usage report to a server. The only network use is loading the page itself. The libraries are included in the site, so the file is not handed to anyone else.

The site is published from the `main` branch with GitHub Actions.
