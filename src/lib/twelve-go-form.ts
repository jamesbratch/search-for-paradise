/**
 * 12Go's search form, exactly as their affiliate dashboard gives it (section 2 of
 * docs/12go-official-widgets.md; a test compares them). Don't change a character: their
 * terms are to use it as provided, "Powered by" link included.
 */
export const TWELVE_GO_FORM = `<script src="//cdn0.trainbusferry.com/tools/form/en/?id=17995494&domain=12go.asia" data-one2go="17995494" data-color="default" data-language="en" data-width="250" data-height="320" data-border="1" data-origin-empty=true data-destination-empty=true data-sub_id="sfp-form" data-domain="12go.asia"></script><div id="powered">Powered by <a href="https://12go.asia/?z=17995494&sub_id=sfp-form">12Go system</a></div>`;

/** What their script puts beside itself once it, and what it loads, have arrived. */
export const FORM_READY = ".one2go";

/** After this long without a form, the card gives a plain link instead. */
export const FORM_WAIT_MS = 12_000;
