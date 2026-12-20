# ER Diagram — Todo Application

One user has many tasks; each task belongs to exactly one user.
Notifications are **not stored** — they are pushed live over WebSocket / email,
and the task's `status` in the database is always the source of truth.

```mermaid
erDiagram
    USER ||--o{ TASK : owns

    USER {
        ObjectId _id PK
        string username UK "unique, 3-30 chars"
        string email UK "unique, used for overdue emails"
        string password "bcrypt hash"
        datetime createdAt
        datetime updatedAt
    }

    TASK {
        ObjectId _id PK
        string title "required, max 200 chars"
        string description "optional, max 1000 chars"
        string status "pending | overdue | completed | deleted"
        datetime dueDate "required"
        datetime overdueAt "set when it becomes overdue"
        datetime completedAt "set when completed"
        ObjectId user FK "references USER._id"
        datetime createdAt
        datetime updatedAt
    }
```

## Task state machine

```
            due date passes                 
  pending ───────────────────▶ overdue      (automatic; WebSocket + email to owner)
     │  ▲                         │
     │  │ reopen                  │
     ▼  │ (→ overdue if past due) ▼
          completed ◀─────────────┘         (user action; WebSocket to owner)

  any state ──▶ deleted                     (soft delete, user action)
```

For drawSQL (https://drawsql.app), recreate as two tables:

- **users**: id (PK), username (unique), email (unique), password, created_at, updated_at
- **tasks**: id (PK), title, description, status, due_date, overdue_at, completed_at, user_id (FK → users.id), created_at, updated_at
