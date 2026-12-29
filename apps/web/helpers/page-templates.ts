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
  {
    id: "prd",
    name: "Product requirements",
    purpose: "Define a product's purpose, users, features and how success is measured.",
    sections: [
      { heading: "Problem", prompt: "Who has this problem, how often, and what it costs them today." },
      {
        heading: "Goals and non-goals",
        prompt: "What this release must achieve, and what it deliberately leaves out.",
      },
      { heading: "Users and scenarios", prompt: "Describe the main users and the situations they use this in." },
      { heading: "Requirements", prompt: "List each requirement with its priority (must, should, could)." },
      { heading: "Success metrics", prompt: "Name each metric, its baseline, its target and when it is measured." },
      { heading: "Open questions", prompt: "Record what is still undecided and who will decide it." },
    ],
  },
  {
    id: "tech-design",
    name: "Technical design",
    purpose: "Agree on how a change will be built before the work starts.",
    sections: [
      { heading: "Summary", prompt: "Describe the change in two or three sentences." },
      { heading: "Current state", prompt: "How the system works today, and what limits it." },
      { heading: "Proposed design", prompt: "Components, data, interfaces and the flow between them." },
      { heading: "Alternatives", prompt: "Other approaches considered and why they were not chosen." },
      { heading: "Risks and rollout", prompt: "Migration, testing, monitoring and how to roll back." },
    ],
  },
  {
    id: "one-on-one",
    name: "1:1 meeting",
    purpose: "Keep a running agenda and notes for one-to-one meetings.",
    sections: [
      { heading: "Their topics", prompt: "What they want to talk about first." },
      { heading: "My topics", prompt: "Feedback, updates or questions to raise." },
      { heading: "Growth", prompt: "Progress on goals, skills or projects they want to grow in." },
      { heading: "Action items", prompt: "Who does what before the next meeting." },
    ],
  },
  {
    id: "sprint-planning",
    name: "Sprint planning",
    purpose: "Choose the sprint goal, check capacity and agree on the work.",
    sections: [
      { heading: "Sprint goal", prompt: "One sentence on what this sprint should achieve." },
      { heading: "Capacity", prompt: "Who is available, for how many days, and planned time off." },
      { heading: "Committed work", prompt: "Link the work items the team commits to, highest priority first." },
      { heading: "Risks and dependencies", prompt: "What could block the goal, and who is following it up." },
    ],
  },
  {
    id: "project-kickoff",
    name: "Project kickoff",
    purpose: "Align the team on a project's vision, scope, roles and milestones.",
    sections: [
      { heading: "Why this project", prompt: "The problem, the opportunity and why now." },
      { heading: "Scope", prompt: "What is in, what is out, and how changes to scope are decided." },
      { heading: "Team and roles", prompt: "Who owns, decides, builds and reviews." },
      { heading: "Milestones", prompt: "Key dates and what is delivered at each." },
      { heading: "Ways of working", prompt: "Meetings, channels and how progress is reported." },
    ],
  },
  {
    id: "standup",
    name: "Daily standup",
    purpose: "Share progress, plans and blockers in a few minutes a day.",
    sections: [
      { heading: "Yesterday", prompt: "What each person finished." },
      { heading: "Today", prompt: "What each person plans to work on." },
      { heading: "Blockers", prompt: "What is stuck, and who can help unblock it." },
    ],
  },
  {
    id: "mvp",
    name: "MVP ideation",
    purpose: "Shape the smallest release that tests an idea with real users.",
    sections: [
      { heading: "Idea", prompt: "The product idea and the user it is for." },
      { heading: "Riskiest assumption", prompt: "What must be true for the idea to work." },
      { heading: "Smallest test", prompt: "The least you can build or show to test that assumption." },
      { heading: "Success signal", prompt: "What result would make you continue, change course or stop." },
      { heading: "Release plan", prompt: "Who sees it first, when, and how you will collect feedback." },
    ],
  },
  {
    id: "okrs",
    name: "Objectives and key results",
    purpose: "Set measurable goals for the team and track them through the period.",
    sections: [
      { heading: "Period", prompt: "The quarter or period these goals cover." },
      { heading: "Objective", prompt: "A short, inspiring statement of what you want to achieve." },
      { heading: "Key results", prompt: "Three to five measurable results, each with a start value and a target." },
      { heading: "Initiatives", prompt: "The projects and epics expected to move each key result." },
      { heading: "Check-ins", prompt: "Record progress and confidence at each review." },
    ],
  },
  {
    id: "postmortem",
    name: "Incident postmortem",
    purpose: "Learn from an incident and agree on how to prevent it.",
    sections: [
      { heading: "Summary", prompt: "What happened, who was affected and for how long." },
      { heading: "Timeline", prompt: "Detection, response and resolution, with times." },
      { heading: "Root cause", prompt: "Why it happened, beyond the first trigger. Focus on systems, not people." },
      { heading: "What went well", prompt: "What helped detect or fix it quickly." },
      { heading: "Action items", prompt: "Each fix, its owner and due date, linked to a work item." },
    ],
  },
];

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char
  );
}

/** A template as the HTML a new doc starts with. */
export function renderPageTemplate(template: PageTemplate): string {
  return template.sections
    .map((section) => `<h2>${escapeHtml(section.heading)}</h2><p>${escapeHtml(section.prompt)}</p>`)
    .join("");
}
