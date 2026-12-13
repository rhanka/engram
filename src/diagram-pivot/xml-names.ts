// XML 1.0 Fifth Edition NameStartChar and NameChar, with NCName excluding colon.
const NC_START = "A-Z_a-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u02FF\u0370-\u037D\u037F-\u1FFF" +
  "\u200C-\u200D\u2070-\u218F\u2C00-\u2FEF\u3001-\uD7FF\uF900-\uFDCF\uFDF0-\uFFFD\\u{10000}-\\u{EFFFF}";
const NC_EXTRA = "0-9.\u00B7\u0300-\u036F\u203F-\u2040-";
const NC_NAME = `[${NC_START}][${NC_START}${NC_EXTRA}]*`;
const NAME = `[:${NC_START}][:${NC_START}${NC_EXTRA}]*`;

export const XML_NAME = new RegExp(`^${NAME}$`, "u");
export const XML_QNAME = new RegExp(`^${NC_NAME}(?::${NC_NAME})?$`, "u");

export function xmlNamePattern(): RegExp {
  return new RegExp(NAME, "uy");
}
