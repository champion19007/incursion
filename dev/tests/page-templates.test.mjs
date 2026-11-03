import assert from "node:assert/strict";
import test from "node:test";
import { pageTemplates, renderPageTemplate } from "../../apps/web/helpers/page-templates.ts";

test("each template produces editable document headings with plain guidance", () => {
  assert.equal(new Set(pageTemplates.map((template) => template.id)).size, pageTemplates.length);
  for (const template of pageTemplates) {
    const html = renderPageTemplate(template);
    assert.ok(template.sections.length >= 4);
    assert.equal((html.match(/<h2>/g) ?? []).length, template.sections.length);
    assert.ok(html.includes("<p>"));
    assert.ok(!/<script|https?:|onerror=|[0-9]{4}-[0-9]{2}-[0-9]{2}/i.test(html));
  }
});

test("meeting and retrospective templates include actionable follow-up", () => {
  const meeting = pageTemplates.find((template) => template.id === "meeting");
  const retro = pageTemplates.find((template) => template.id === "retrospective");
  assert.ok(
    meeting.sections.some(
      (section) => /Action items/.test(section.heading) && /owner.*due date.*work item/.test(section.prompt)
    )
  );
  assert.ok(retro.sections.some((section) => /Follow-up/.test(section.heading) && /review date/.test(section.prompt)));
});

test("template content cannot insert HTML through headings or prompts", () => {
  const html = renderPageTemplate({
    id: "untrusted",
    name: "",
    purpose: "",
    sections: [{ heading: '<img src=x onerror="alert(1)">', prompt: "<script>&'\"</script>" }],
  });
  assert.ok(!html.includes("<img"));
  assert.ok(!html.includes("<script>"));
  assert.ok(html.includes("&lt;img"));
  assert.ok(html.includes("&amp;"));
  assert.ok(html.includes("&#39;"));
  assert.ok(html.includes("&quot;"));
});
