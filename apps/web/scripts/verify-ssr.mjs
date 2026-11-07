import assert from "node:assert/strict";
import { render } from "../dist/server/entry-server.js";

const testWebsite = {
  slug: "test-business",
  businessName: "Test Business Cafe",
  description: "Temporary SSR smoke-test content.",
  seo: {
    title: "Test Business Cafe | Habesha Sites",
    description: "A temporary description for the SSR smoke test.",
    canonicalUrl: "https://example.test/site/test-business",
    openGraphImageUrl: "https://example.test/test-business.jpg",
  },
};

const html = render("/site/test-business", testWebsite);

assert.match(html, /Test Business Cafe/);
assert.match(html, /Temporary SSR smoke-test content\./);
assert.match(html, /<title>Test Business Cafe \| Habesha Sites<\/title>/);
assert.match(html, /name="description" content="A temporary description for the SSR smoke test\."/);
assert.match(html, /rel="canonical" href="https:\/\/example\.test\/site\/test-business"/);
assert.match(html, /property="og:image" content="https:\/\/example\.test\/test-business\.jpg"/);

console.log("SSR smoke test passed for /site/test-business.");
