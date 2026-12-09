import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router";
import { ThemeProvider } from "./ThemeProvider";
import { ThemeToggle } from "@/components/ThemeToggle";
import { PublicLayout } from "@/app/layouts/PublicLayout";

test("theme preference starts in light mode with an accessible dark-mode action",()=>{
  const html=renderToStaticMarkup(<ThemeProvider><ThemeToggle/></ThemeProvider>);
  assert.match(html,/aria-label="Switch to dark mode"/u);
  assert.match(html,/Dark mode/u);
});

test("public customer websites do not render the platform theme toggle",()=>{
  const html=renderToStaticMarkup(<MemoryRouter initialEntries={["/site/demo-cafe"]}><Routes><Route element={<PublicLayout/>} path="*"><Route element={<p>site</p>} index /></Route></Routes></MemoryRouter>);
  assert.doesNotMatch(html,/Switch to dark mode/u);
  assert.doesNotMatch(html,/Switch to light mode/u);
});
