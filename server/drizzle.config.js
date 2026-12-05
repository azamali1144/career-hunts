export default {
  dialect: 'postgresql',
  schema: './src/db/schema.js',
  out: './drizzle',
  dbCredentials: { url: process.env.DATABASE_URL || 'postgres://career:career@localhost:5432/career_hunts' },
};
