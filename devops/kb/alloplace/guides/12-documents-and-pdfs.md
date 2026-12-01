# AlloPlace documents and PDFs

Which files AlloPlace takes, how it reads PDFs, scans and tables, why a document might not be used, and how to write documents your AI receptionist answers well from.

## Which files can I upload to AlloPlace?

PDF, Word (DOCX), plain text (TXT) and Markdown files, up to 25 MB each, one file at a time, on the **Knowledge** screen or the **Add training documents** setup step.

Other formats aren't accepted. Save a spreadsheet, a slide deck, a Google Doc, an old .doc file or a web page as a PDF or DOCX first, or copy the text into a text entry. Photos and image files such as JPG or PNG can't be uploaded on their own: put them in a PDF, and the app reads their text with text recognition.

Also asked as: file types, supported formats, upload limit, Excel, PowerPoint, image upload, Google Docs, file size.

## How does AlloPlace read a PDF?

When you upload a PDF, the app pulls out its text page by page. It keeps a table's rows together, with the cells of a row side by side, keeps footnotes, and notes which page each part came from. Pages that are only pictures, such as a scan, are read with text recognition (OCR).

The text is then cut into short passages and indexed, so when a customer asks a question, the receptionist searches your documents by keywords and by meaning and answers from the passages it finds. It doesn't read the whole document on every call, which is why clear headings and one topic per section help.

## Can AlloPlace read a scanned PDF or a photo of a document?

Yes, up to 25 pages. When a PDF page has no text of its own, the app reads it with text recognition, which works best on English and French text that is printed, straight and clear. A scan of more than 25 pages can't be read: split it into smaller PDFs, or upload a copy that has its text.

Handwriting, faint copies, low-resolution photos, decorative fonts and text over pictures often read poorly. Check what the app read by opening the document on the **Knowledge** screen. A 25-page scan can take a minute or more to read.

Also asked as: OCR, scanned document, image PDF, picture of a menu, handwritten notes, text recognition.

## Does AlloPlace read tables, price lists and menus?

Yes. In a PDF, each table row stays together, with its cells side by side, so "Furnace tune-up | 90 minutes | CA$149" keeps the service, its length and its price on one line. Word files keep the text of a table but not its layout, so for price tables, upload a PDF or write each item on its own line, such as "Furnace tune-up: CA$149, about 90 minutes".

Tips for menus and price lists: put the name and the price on the same line, write prices in full with the currency, note what's included and any conditions, and date the list so it's clear which prices are current.

## How long does it take before the receptionist uses a document?

Usually a few minutes. The document's status on the **Knowledge** screen goes from **Queued** to **Indexing**, with a progress bar, to **Ready**, and the receptionist uses it from then on. Long documents and scans take longer. A text entry is faster: it reaches the receptionist within moments of saving.

## My document shows Error, or no text. What can I do?

Select the document on the **Knowledge** screen to see why:

- **"We couldn't read the text in this document."** or **"No readable text was extracted from the document."**: the app found no text it could use, as with a scan of more than 25 pages, a blank or image-only file it couldn't recognize, or a file protected by a password. Upload a copy that has its text, split the scan, or paste the text into a text entry.
- **"Knowledge storage limit reached."**: the business holds all the text its plan includes. Delete documents you no longer need, or move to a plan with more storage.
- **"Documents must be 25 MB or smaller."** or **"Supported document types are PDF, DOCX, TXT, and Markdown."**: split the file or save it as one of those types.

If an upload keeps failing, check your connection and try again, then email support@alloplace.com with the file's name and the **Error ID** if one shows.

Also asked as: upload failed, document error, PDF not working, can't read my PDF, indexing stuck.

## How do I update a document?

Documents can't be edited in the app. Upload the new version, wait until it shows **Ready**, then delete the old one with **Delete** in its **More options** menu, so the receptionist doesn't answer from out-of-date prices. To stop using a document for a while without deleting it, select **Disable**.

For facts that change often, such as this week's hours or a seasonal offer, use a text entry instead: you can edit it, and the change reaches the receptionist within moments.

## Does a big PDF use up my knowledge storage?

Only its text counts, not the file's size. A 20 MB brochure full of photos with two pages of text takes a few kilobytes. Your plan's storage, shown as **Knowledge base** on **Settings** > **Usage**, is 1 MB on Free, 5 MB on Starter and 20 MB on Pro and prepaid plans, and 1 MB holds roughly 150,000 words of text. Documents that are turned off still count, so delete those you no longer need.

## How do I write documents the receptionist answers well from?

- **One topic per section,** each under a clear heading, such as "Cancellation policy" or "Service area".
- **Write it as you'd say it to a customer,** in full sentences, with the answer near the start of each section.
- **Be specific:** prices with the currency, times with the time zone, areas by city or postal code.
- **Keep one current version** of each fact. Two documents with different prices confuse answers.
- **Leave out internal notes,** passwords and anything you wouldn't tell a customer: the receptionist may say what's in its knowledge.
- **Split long manuals** into short documents by topic, and turn off what doesn't help customers.

Also asked as: best practices, tips for documents, how to format documents, what to upload.

## Who can see my documents?

Everyone on your team can see your knowledge and read the text the app took from each document, on the **Knowledge** screen. Only owners and admins can add, turn off or delete entries. Your documents are used only by your business's receptionists, which may repeat what's in them to customers, so upload only what customers may hear.

AlloPlace doesn't use your documents to train AI models. OpenAI processes their text to make the search work, under business terms that don't let it train on your data. With several receptionists, choose who uses each entry with **Available to** in its **More options** menu.
