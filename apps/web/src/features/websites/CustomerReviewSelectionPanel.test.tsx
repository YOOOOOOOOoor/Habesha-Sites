import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CustomerReviewSelectionPanel } from "./CustomerReviewSelectionPanel.js";

const review={id:"ae54c4e5-344a-4e6c-90d3-53e07c5d2901",customerName:"Owner library review",rating:5,photoAssetId:null,photoUrl:null,createdAt:"2026-01-01T00:00:00.000Z",updatedAt:"2026-01-01T00:00:00.000Z",websites:[]};
const render=(role:"owner"|"editor")=>renderToStaticMarkup(createElement(CustomerReviewSelectionPanel,{role,reviews:[review],selectedReviewIds:[],onSelectionChange:()=>undefined}));

test("owner sees their review library and selection control",()=>{const html=render("owner");assert.match(html,/Owner library review/u);assert.match(html,/type="checkbox"/u);});
test("Editor sees the owner-only explanation without the personal library or selection controls",()=>{const html=render("editor");assert.match(html,/Only the website owner can manage the reviews selected for this website/u);assert.match(html,/Ask the website owner to select, deselect, or reorder Customer Reviews/u);assert.doesNotMatch(html,/Owner library review|type="checkbox"/u);});
