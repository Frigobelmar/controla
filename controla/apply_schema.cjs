const fs = require('fs');

async function main() {
  const sql = `
    DO $$
    BEGIN
      BEGIN
        ALTER TABLE contas_bancarias RENAME COLUMN data_criacao TO created_at;
      EXCEPTION
        WHEN undefined_column THEN
          -- column data_criacao doesn't exist, maybe created_at already exists
      END;
      
      BEGIN
        ALTER TABLE contas_bancarias ADD COLUMN created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW();
      EXCEPTION
        WHEN duplicate_column THEN
          -- already exists
      END;
    END $$;
  `;
  
  const token = process.env.SUPABASE_ACCESS_TOKEN;
  const ref = process.env.SUPABASE_PROJECT_REF;
  if (!token || !ref) {
    console.error("Defina SUPABASE_ACCESS_TOKEN e SUPABASE_PROJECT_REF no ambiente antes de rodar.");
    process.exit(1);
  }
  
  try {
    const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ query: sql })
    });
    
    const text = await res.text();
    console.log("Status:", res.status);
    console.log("Response:", text);
  } catch (e) {
    console.error("Error:", e);
  }
}

main();
