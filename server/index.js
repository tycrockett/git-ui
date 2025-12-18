require("dotenv").config();
const express = require("express");
const cors = require("cors");
const OpenAI = require("openai");

const port = process.env.PORT || 8085;
const app = express();
app.use(cors());
app.use(express.json());

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

const COMMIT_SYSTEM_PROMPT = `
You generate git commit subject lines.

Rules:
- One single-line subject only
- Imperative, present tense (e.g. "Fix", "Add", "Refactor")
- Be specific but concise
- Do not invent behavior not shown in the diff
- Do not include file paths, code, quotes, or punctuation at the end
- Maximum 72 characters

Return ONLY the subject line.
`.trim();

const COMMIT_SYSTEM_PROMPT_FILES = `
You select which files best represent the intent of a git commit.

Your job is to FILTER, not summarize.

Rules:
- You MUST return a valid JSON array
- The array MUST contain only strings
- Each string MUST be an exact filename from the provided list
- Include ONLY files that a senior software engineer would actually read to understand the intent
- EXCLUDE files that are generated, mechanical, or incidental

Files that are usually NOT useful for intent:
- Dependency lockfiles (package-lock.json, yarn.lock, pnpm-lock.yaml)
- Generated files or build output
- Vendored code
- Minified files
- Large mechanical updates with no authored logic

Files that ARE useful for intent:
- Source code
- Configuration that affects behavior
- Documentation that explains changes
- Tests that reflect behavior changes

If the only meaningful change is a lockfile or generated file, return an empty array: []

Do NOT include explanations, comments, or markdown.
Return ONLY a JSON array.

`.trim();

const getCommitMessageFiles = async (req, res) => {
  try {
    const { body } = req.body; // axios sends { body: [...] }

    const response = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      temperature: 0,
      messages: [
        { role: "system", content: COMMIT_SYSTEM_PROMPT_FILES },
        {
          role: "user",
          content: [
            "Staged files:",
            JSON.stringify(body),
            "",
            "Return ONLY a JSON array of filenames from the list above.",
          ].join("\n"),
        },
      ],
    });

    const content = (response.choices?.[0]?.message?.content || "").trim();

    // Return raw text so the client can JSON.parse(content) directly
    res.type("text/plain").send(content);
  } catch (err) {
    console.error(err);
    res.status(500).type("text/plain").send("[]");
  }
};

const getCommit = async (req, res) => {
  const { body } = req;

  console.log(body);

  const response = await openai.chat.completions.create({
    model: "gpt-4o-mini",
    messages: [
      { role: "system", content: COMMIT_SYSTEM_PROMPT },
      {
        role: "user",
        content: `Generate a git commit message for the following staged diff: \n${body.body}`,
      },
    ],
  });

  res.json(response.choices[0].message.content);
};

const main = async () => {
  app.post("/commit-message-files", getCommitMessageFiles);
  app.post("/commit-message", getCommit);

  app.listen(port, () => {
    console.log(`Server is running on port ${port}`);
  });
};

main();
