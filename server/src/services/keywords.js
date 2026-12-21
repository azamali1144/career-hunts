/**
 * Canonical skill dictionary. Each entry: canonical name, aliases (matched on word boundaries,
 * case-insensitive) and a domain tag used for AI vs SDE routing.
 * Shared by fit scoring, the ATS score and the resume tailoring engine.
 */
const K = (name, aliases = [], domain = 'sde') => ({ name, aliases: [name, ...aliases], domain });

export const SKILLS = [
  // AI / ML
  K('LLM', ['LLMs', 'large language model', 'large language models'], 'ai'),
  K('Generative AI', ['GenAI', 'Gen AI', 'generative-ai'], 'ai'),
  K('Agentic AI', ['AI agents', 'AI agent', 'agentic', 'autonomous agents', 'multi-agent', 'multi agent', 'agent orchestration'], 'ai'),
  K('RAG', ['retrieval-augmented generation', 'retrieval augmented generation'], 'ai'),
  K('LangChain', [], 'ai'),
  K('LangGraph', [], 'ai'),
  K('CrewAI', [], 'ai'),
  K('Prompt Engineering', ['prompt design'], 'ai'),
  K('Vector Databases', ['vector database', 'vector db', 'vector dbs', 'vector store'], 'ai'),
  K('Pinecone', [], 'ai'),
  K('Qdrant', [], 'ai'),
  K('OpenAI', ['OpenAI APIs', 'OpenAI API', 'GPT'], 'ai'),
  K('Machine Learning', ['ML', 'machine-learning'], 'ai'),
  K('Deep Learning', [], 'ai'),
  K('NLP', ['natural language processing'], 'ai'),
  K('Computer Vision', [], 'ai'),
  K('Predictive Analytics', ['predictive modelling', 'predictive modeling', 'predictive models'], 'ai'),
  K('Recommendation Engines', ['recommendation engine', 'recommender systems', 'recommendation system'], 'ai'),
  K('Data Science', ['data scientist'], 'ai'),
  K('MCP', ['Model Context Protocol', 'MCP servers', 'MCP server'], 'ai'),
  K('Azure AI', ['Azure AI Foundry', 'Azure OpenAI', 'Copilot Studio'], 'ai'),
  K('LLM Evaluation', ['LLM eval', 'evals'], 'ai'),
  K('PyTorch', [], 'ai'),
  K('TensorFlow', [], 'ai'),
  K('Scikit-learn', ['sklearn', 'scikit learn'], 'ai'),
  K('Pandas', [], 'ai'),
  K('NumPy', [], 'ai'),
  K('Airflow', ['Apache Airflow'], 'ai'),
  K('Apache Spark', ['Spark', 'PySpark'], 'ai'),
  K('ETL', ['ETL/ELT', 'ELT', 'ETL pipelines', 'data pipelines'], 'ai'),
  K('Chatbots', ['chatbot', 'conversational AI'], 'ai'),
  K('Fraud Detection', [], 'ai'),

  // Languages
  K('JavaScript', ['JS', 'ES6'], 'sde'),
  K('TypeScript', ['TS'], 'sde'),
  K('Python', [], 'both'),
  K('Go', ['Golang'], 'sde'),
  K('PHP', [], 'sde'),
  K('Java', [], 'sde'),
  K('C#', ['.NET', 'dotnet', 'ASP.NET'], 'sde'),
  K('C++', [], 'sde'),
  K('SQL', [], 'sde'),
  K('Bash', ['shell scripting'], 'sde'),

  // Backend
  K('Node.js', ['NodeJS', 'Node JS', 'Node'], 'sde'),
  K('NestJS', ['Nest.js', 'Nest JS', 'Nest'], 'sde'),
  K('Express.js', ['ExpressJS', 'Express JS', 'Express'], 'sde'),
  K('Flask', [], 'both'),
  K('FastAPI', [], 'both'),
  K('Django', [], 'sde'),
  K('Laravel', [], 'sde'),
  K('Loopback', [], 'sde'),
  K('Microservices', ['microservice', 'micro-services', 'microservices architecture'], 'sde'),
  K('REST APIs', ['REST', 'RESTful', 'RESTful APIs', 'REST API'], 'sde'),
  K('GraphQL', [], 'sde'),
  K('Socket.io', ['WebSockets', 'WebSocket', 'Socket IO'], 'sde'),
  K('RabbitMQ', ['Rabbit MQ'], 'sde'),
  K('Kafka', ['Apache Kafka', 'Kofka'], 'sde'),
  K('BullMQ', ['Bull MQ'], 'sde'),
  K('Redis', [], 'sde'),
  K('Elasticsearch', ['Elastic Search', 'ELK'], 'sde'),
  K('Distributed Systems', ['distributed system'], 'sde'),
  K('System Design', ['solution architecture', 'solutions architecture', 'software architecture', 'enterprise architecture'], 'sde'),
  K('Serverless', ['serverless functions'], 'sde'),

  // Frontend
  K('React', ['React.js', 'ReactJS', 'React JS'], 'sde'),
  K('Next.js', ['NextJS', 'Next JS'], 'sde'),
  K('Vue.js', ['Vue', 'VueJS', 'Vue JS'], 'sde'),
  K('Angular', ['AngularJS', 'Angular JS'], 'sde'),
  K('Svelte', ['SvelteJS'], 'sde'),
  K('Redux', [], 'sde'),
  K('Tailwind CSS', ['Tailwind', 'Tailwind UI'], 'sde'),
  K('Material UI', ['MUI'], 'sde'),
  K('HTML5', ['HTML'], 'sde'),
  K('CSS3', ['CSS', 'SASS', 'LESS'], 'sde'),
  K('React Native', [], 'sde'),
  K('Shopify', ['Shopify apps'], 'sde'),
  K('PWA', ['progressive web apps'], 'sde'),

  // Data
  K('PostgreSQL', ['Postgres'], 'sde'),
  K('MySQL', [], 'sde'),
  K('MongoDB', ['Mongo', 'Mongoose'], 'sde'),
  K('DynamoDB', [], 'sde'),
  K('Cassandra', [], 'sde'),
  K('SQL Server', ['MS SQL Server', 'MSSQL'], 'sde'),
  K('Oracle', [], 'sde'),
  K('Data Modeling', ['data modeler', 'data modelling', 'data modeller'], 'sde'),
  K('Database Optimization', ['performance tuning', 'query optimization', 'database performance'], 'sde'),

  // Cloud / DevOps
  K('AWS', ['Amazon Web Services'], 'sde'),
  K('AWS Lambda', ['Lambda'], 'sde'),
  K('GCP', ['Google Cloud', 'Google Cloud Platform'], 'sde'),
  K('Azure', ['Microsoft Azure'], 'sde'),
  K('Docker', ['containers', 'containerization'], 'sde'),
  K('Kubernetes', ['K8s', 'EKS', 'AKS', 'GKE'], 'sde'),
  K('CI/CD', ['CI CD', 'continuous integration', 'continuous delivery', 'CI/CD pipelines'], 'sde'),
  K('Jenkins', [], 'sde'),
  K('Terraform', [], 'sde'),
  K('Infrastructure as Code', ['IaC'], 'sde'),
  K('DevOps', [], 'sde'),
  K('Linux', [], 'sde'),
  K('Nginx', [], 'sde'),

  // Practices
  K('Team Leadership', ['team lead', 'tech lead', 'leadership', 'mentoring', 'mentorship'], 'both'),
  K('Agile', ['Scrum', 'Agile/Scrum'], 'both'),
  K('Testing', ['unit testing', 'TDD', 'Jest', 'automated testing'], 'sde'),
  K('Security', ['application security', 'OWASP', 'authentication', 'JWT', 'OAuth'], 'sde'),
  K('SaaS', ['multi-tenant'], 'sde'),
];

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const compiled = SKILLS.map((s) => ({
  ...s,
  re: new RegExp(
    `(?<![A-Za-z0-9])(?:${s.aliases.map(escapeRe).sort((a, b) => b.length - a.length).join('|')})(?![A-Za-z0-9])`,
    // Short all-caps aliases (ML, JS, TS, Go) must match case-sensitively to avoid "go to", "ts" noise.
    'i',
  ),
  strict: s.aliases.filter((a) => /^[A-Z]{2,3}$|^Go$|^Node$|^Nest$|^Express$|^Spark$|^Lambda$|^Vue$|^Mongo$|^REST$|^HTML$|^CSS$|^LESS$|^SASS$|^Oracle$|^Java$/.test(a)),
}));

/** Return canonical skills found in text, e.g. ['Node.js', 'AWS']. */
export function extractSkills(text = '') {
  const t = String(text);
  const found = [];
  for (const s of compiled) {
    let hit = false;
    for (const alias of s.aliases) {
      const isStrict = s.strict.includes(alias);
      const re = new RegExp(`(?<![A-Za-z0-9.#+])${escapeRe(alias)}(?![A-Za-z0-9#+])`, isStrict ? '' : 'i');
      if (re.test(t)) { hit = true; break; }
    }
    if (hit) found.push(s.name);
  }
  return found;
}

/** Exact spelling used in `text` for a canonical skill (for ATS literal matching), or null. */
export function literalSpelling(skillName, text = '') {
  const s = compiled.find((x) => x.name === skillName);
  if (!s) return null;
  for (const alias of s.aliases) {
    const re = new RegExp(`(?<![A-Za-z0-9.#+])${escapeRe(alias)}(?![A-Za-z0-9#+])`, s.strict.includes(alias) ? '' : 'i');
    const m = String(text).match(re);
    if (m) return m[0];
  }
  return null;
}

export const skillDomain = (name) => SKILLS.find((s) => s.name === name)?.domain || 'sde';

const PRACTICES = new Set(['Team Leadership', 'Agile', 'Testing', 'Security', 'SaaS', 'System Design', 'Database Optimization']);
/** Tech skills first, soft/practice skills last (reads better in "mostly with X, Y and Z"). */
export const techFirst = (skills) => [...skills].sort((a, b) => Number(PRACTICES.has(a)) - Number(PRACTICES.has(b)));

/** How many times a canonical skill (any of its spellings) appears in `text`. */
export function countSkill(skillName, text = '') {
  const s = compiled.find((x) => x.name === skillName);
  if (!s || !text) return 0;
  let n = 0;
  for (const alias of s.aliases) {
    const re = new RegExp(`(?<![A-Za-z0-9.#+])${escapeRe(alias)}(?![A-Za-z0-9#+])`, s.strict.includes(alias) ? 'g' : 'gi');
    n += (String(text).match(re) || []).length;
  }
  return n;
}
