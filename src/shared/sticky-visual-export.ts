/** Sticky-only content export. The interactive palette stays in the app;
 * the export is a clean neutral paper card with just the user's authored body.
 * Stored titles and metadata are retained in the database, never painted. */
export function stickyExportArticle(){const article=document.createElement('article');article.className='sticky-export';return article}
export function stickyExportCard(body:HTMLElement){body.className='collection-export-row sticky-export-card';return body}
