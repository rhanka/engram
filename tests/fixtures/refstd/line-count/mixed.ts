// a comment line is not counted

/**
 * a doc block is not counted, nor are its delimiters
 */

const url = "http://example.test/path"; // code with a trailing line comment is counted
const opaque = "/* not a comment */"; // block delimiters inside a string open no comment
const kept = 1; /* a trailing block comment hides nothing of the code before it */
/* a leading block
   spanning two lines is not counted */
const after = kept; // counted
