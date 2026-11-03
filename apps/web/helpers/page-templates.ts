export type PageTemplate = {
  id: string;
  name: string;
  purpose: string;
  sections: { heading: string; prompt: string }[];
};

export const pageTemplates: PageTemplate[] = [
  {
    id: "meeting",
    name: "Meeting notes",
    purpose: "Prepare an agenda, record decisions, and assign follow-up work.",
    sections: [
      { heading: "Purpose", prompt: "What decision or outcome does this meeting need?" },
      { heading: "Date and participants", prompt: "Add the meeting date, facilitator, and participants." },
      { heading: "Agenda", prompt: "List topics in order, with an owner and time allowance for each." },
      { heading: "Decisions", prompt: "Record what was agreed, why, and any unresolved questions." },
      {
        heading: "Action items",
        prompt: "Add each next step, its owner, due date, and a link to the project work item.",
      },
    ],
  },
  {
    id: "retrospective",
    name: "Retrospective",
    purpose: "Review how the team worked and choose the next improvement.",
    sections: [
      { heading: "Scope", prompt: "Name the sprint, release, or period being reviewed." },
      { heading: "What worked", prompt: "Capture practices and outcomes to keep." },
      { heading: "What was difficult", prompt: "Describe obstacles with concrete examples, without assigning blame." },
      { heading: "What to try next", prompt: "Choose a small improvement the team can test." },
      { heading: "Follow-up", prompt: "Link an improvement work item, assign an owner, and set a review date." },
    ],
  },
  {
    id: "risk-review",
    name: "Risk review",
    purpose: "Describe a risk, assess its effect, and plan a response.",
    sections: [
      { heading: "Risk and cause", prompt: "What could happen, and what would cause it?" },
      {
        heading: "Likelihood and impact",
        prompt: "State the likelihood, effect, and evidence behind your assessment.",
      },
      {
        heading: "Early warning signs",
        prompt: "What signal will tell the team that the risk is becoming more likely?",
      },
      {
        heading: "Mitigation and contingency",
        prompt: "Describe prevention steps and the response if the risk occurs.",
      },
      {
        heading: "Owner and review",
        prompt: "Assign an owner, link mitigation work items, and set the next review date.",
      },
    ],
  },
  {
    id: "swot",
    name: "SWOT analysis",
    purpose: "Examine strengths, weaknesses, opportunities, and threats.",
    sections: [
      { heading: "Decision and scope", prompt: "What project or decision are you evaluating?" },
      { heading: "Strengths", prompt: "Which internal capabilities help achieve the goal?" },
      { heading: "Weaknesses", prompt: "Which internal constraints could prevent success?" },
      { heading: "Opportunities", prompt: "Which external conditions could help?" },
      { heading: "Threats", prompt: "Which external conditions could cause harm?" },
      { heading: "Actions", prompt: "Choose responses and link them to goals or project work items." },
    ],
  },
  {
    id: "business-model",
    name: "Business model",
    purpose: "Document the assumptions behind a product or service.",
    sections: [
      { heading: "Customer segments", prompt: "Who needs this, and which segment comes first?" },
      { heading: "Value proposition", prompt: "What problem do you solve for those customers?" },
      { heading: "Channels and relationships", prompt: "How will customers find, buy, and use the product?" },
      {
        heading: "Revenue and costs",
        prompt: "Describe the revenue model and principal costs. Mark untested numbers as assumptions.",
      },
      { heading: "Activities, resources, and partners", prompt: "What must exist to deliver the value?" },
      { heading: "Assumptions to test", prompt: "List the riskiest assumptions and link validation work items." },
    ],
  },
  {
    id: "project-brief",
    name: "Project brief",
    purpose: "Agree on outcomes, scope, milestones, and responsibilities.",
    sections: [
      { heading: "Problem and desired outcome", prompt: "Describe the problem and link the project goal." },
      { heading: "Success measures", prompt: "How will the team know the outcome has been achieved?" },
      { heading: "Scope", prompt: "List deliverables, boundaries, and constraints." },
      { heading: "Milestones", prompt: "Identify checkpoints and link the relevant cycles, modules, or work items." },
      { heading: "Responsibilities and risks", prompt: "Name decision owners, dependencies, and the main risks." },
    ],
  },
  {
    id: "decision-log",
    name: "Decision record",
    purpose: "Keep a decision's context, alternatives, and consequences together.",
    sections: [
      {
        heading: "Status and date",
        prompt: "State whether this decision is proposed, accepted, or superseded, and add its date.",
      },
      { heading: "Context", prompt: "What situation requires a decision?" },
      { heading: "Options considered", prompt: "Record alternatives and the evidence for each." },
      { heading: "Decision and reasoning", prompt: "State the decision, its owner, and the reason for choosing it." },
      {
        heading: "Consequences and follow-up",
        prompt: "List trade-offs, review triggers, and links to follow-up work items.",
      },
    ],
  },
];

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char
  );
}

export function renderPageTemplate(template: PageTemplate): string {
  return template.sections
    .map((section) => `<h2>${escapeHtml(section.heading)}</h2><p>${escapeHtml(section.prompt)}</p>`)
    .join("");
}
