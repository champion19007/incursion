// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// Model Context Protocol (MCP) tool definitions for Qwertyqas.

export type TMcpTool = {
  name: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, { type: string; description?: string; items?: { type: string } }>;
    required?: string[];
  };
};

export const MCP_TOOLS: TMcpTool[] = [
  {
    name: "list_workspaces",
    description: "List all workspaces the authenticated user belongs to.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "get_workspace",
    description: "Get details and role for a workspace by its slug.",
    inputSchema: {
      type: "object",
      properties: {
        workspace_slug: { type: "string", description: "The workspace slug (e.g. 'demo')" },
      },
      required: ["workspace_slug"],
    },
  },
  {
    name: "list_projects",
    description: "List all visible projects in a workspace.",
    inputSchema: {
      type: "object",
      properties: {
        workspace_slug: { type: "string", description: "The workspace slug" },
      },
      required: ["workspace_slug"],
    },
  },
  {
    name: "get_project",
    description: "Get details of a specific project by its UUID or identifier (e.g. 'BACK').",
    inputSchema: {
      type: "object",
      properties: {
        workspace_slug: { type: "string", description: "The workspace slug" },
        project_id: { type: "string", description: "Project UUID or identifier (e.g. 'PROJ')" },
      },
      required: ["workspace_slug", "project_id"],
    },
  },
  {
    name: "create_project",
    description: "Create a new project in a workspace.",
    inputSchema: {
      type: "object",
      properties: {
        workspace_slug: { type: "string", description: "The workspace slug" },
        name: { type: "string", description: "Name of the project" },
        identifier: { type: "string", description: "Short uppercase identifier (e.g. 'API')" },
        description: { type: "string", description: "Optional project description" },
      },
      required: ["workspace_slug", "name", "identifier"],
    },
  },
  {
    name: "list_work_items",
    description: "List work items (issues) in a project with optional filters.",
    inputSchema: {
      type: "object",
      properties: {
        workspace_slug: { type: "string", description: "The workspace slug" },
        project_id: { type: "string", description: "Project UUID or identifier" },
        state_id: { type: "string", description: "Filter by state UUID" },
        priority: { type: "string", description: "Filter by priority (urgent, high, medium, low, none)" },
        cycle_id: { type: "string", description: "Filter by cycle UUID" },
        assignee_id: { type: "string", description: "Filter by assignee user UUID" },
        search: { type: "string", description: "Search query matched against work item name" },
      },
      required: ["workspace_slug", "project_id"],
    },
  },
  {
    name: "get_work_item",
    description: "Get details of a work item by its UUID or sequence number (e.g. '1').",
    inputSchema: {
      type: "object",
      properties: {
        workspace_slug: { type: "string", description: "The workspace slug" },
        project_id: { type: "string", description: "Project UUID or identifier" },
        work_item_id: { type: "string", description: "Work item UUID or sequence number" },
      },
      required: ["workspace_slug", "project_id", "work_item_id"],
    },
  },
  {
    name: "create_work_item",
    description: "Create a new work item (issue) in a project.",
    inputSchema: {
      type: "object",
      properties: {
        workspace_slug: { type: "string", description: "The workspace slug" },
        project_id: { type: "string", description: "Project UUID or identifier" },
        name: { type: "string", description: "Title of the work item" },
        description: { type: "string", description: "Description text or HTML" },
        priority: { type: "string", description: "Priority: urgent, high, medium, low, or none" },
        state_id: { type: "string", description: "Target state UUID (defaults to project default state)" },
        assignee_ids: { type: "array", items: { type: "string" }, description: "List of assignee user UUIDs" },
        label_ids: { type: "array", items: { type: "string" }, description: "List of label UUIDs" },
        cycle_id: { type: "string", description: "Optional cycle UUID" },
        module_ids: { type: "array", items: { type: "string" }, description: "Optional module UUIDs" },
        parent_id: { type: "string", description: "Optional parent work item UUID" },
      },
      required: ["workspace_slug", "project_id", "name"],
    },
  },
  {
    name: "update_work_item",
    description: "Update fields of an existing work item by its UUID or sequence number.",
    inputSchema: {
      type: "object",
      properties: {
        workspace_slug: { type: "string", description: "The workspace slug" },
        project_id: { type: "string", description: "Project UUID or identifier" },
        work_item_id: { type: "string", description: "Work item UUID or sequence number" },
        name: { type: "string", description: "New title" },
        description: { type: "string", description: "New description text or HTML" },
        priority: { type: "string", description: "New priority" },
        state_id: { type: "string", description: "New state UUID" },
        assignee_ids: { type: "array", items: { type: "string" }, description: "Updated assignee user UUIDs" },
        label_ids: { type: "array", items: { type: "string" }, description: "Updated label UUIDs" },
        cycle_id: { type: "string", description: "Cycle UUID or null to remove" },
        module_ids: { type: "array", items: { type: "string" }, description: "Updated module UUIDs" },
      },
      required: ["workspace_slug", "project_id", "work_item_id"],
    },
  },
  {
    name: "delete_work_item",
    description: "Delete a work item by its UUID or sequence number.",
    inputSchema: {
      type: "object",
      properties: {
        workspace_slug: { type: "string", description: "The workspace slug" },
        project_id: { type: "string", description: "Project UUID or identifier" },
        work_item_id: { type: "string", description: "Work item UUID or sequence number" },
      },
      required: ["workspace_slug", "project_id", "work_item_id"],
    },
  },
  {
    name: "list_comments",
    description: "List comments on a work item.",
    inputSchema: {
      type: "object",
      properties: {
        workspace_slug: { type: "string", description: "The workspace slug" },
        project_id: { type: "string", description: "Project UUID or identifier" },
        work_item_id: { type: "string", description: "Work item UUID or sequence number" },
      },
      required: ["workspace_slug", "project_id", "work_item_id"],
    },
  },
  {
    name: "create_comment",
    description: "Add a comment to a work item.",
    inputSchema: {
      type: "object",
      properties: {
        workspace_slug: { type: "string", description: "The workspace slug" },
        project_id: { type: "string", description: "Project UUID or identifier" },
        work_item_id: { type: "string", description: "Work item UUID or sequence number" },
        comment: { type: "string", description: "Comment body text or HTML" },
      },
      required: ["workspace_slug", "project_id", "work_item_id", "comment"],
    },
  },
  {
    name: "list_states",
    description: "List workflow states configured for a project (e.g. Backlog, Todo, In Progress, Done).",
    inputSchema: {
      type: "object",
      properties: {
        workspace_slug: { type: "string", description: "The workspace slug" },
        project_id: { type: "string", description: "Project UUID or identifier" },
      },
      required: ["workspace_slug", "project_id"],
    },
  },
  {
    name: "list_labels",
    description: "List labels available in a project.",
    inputSchema: {
      type: "object",
      properties: {
        workspace_slug: { type: "string", description: "The workspace slug" },
        project_id: { type: "string", description: "Project UUID or identifier" },
      },
      required: ["workspace_slug", "project_id"],
    },
  },
  {
    name: "list_cycles",
    description: "List planning cycles (sprints) in a project.",
    inputSchema: {
      type: "object",
      properties: {
        workspace_slug: { type: "string", description: "The workspace slug" },
        project_id: { type: "string", description: "Project UUID or identifier" },
      },
      required: ["workspace_slug", "project_id"],
    },
  },
  {
    name: "list_modules",
    description: "List modules in a project.",
    inputSchema: {
      type: "object",
      properties: {
        workspace_slug: { type: "string", description: "The workspace slug" },
        project_id: { type: "string", description: "Project UUID or identifier" },
      },
      required: ["workspace_slug", "project_id"],
    },
  },
];
