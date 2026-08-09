const fs = require('fs');

async function main() {
  const sql = fs.readFileSync('schema.sql', 'utf8');
  
  const token = process.env.SUPABASE_ACCESS_TOKEN;
  const ref = process.env.SUPABASE_PROJECT_REF;
  if (!token || !ref) {
    console.error("Defina SUPABASE_ACCESS_TOKEN e SUPABASE_PROJECT_REF no ambiente antes de rodar.");
    process.exit(1);
  }
  
  try {
    const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/sql`, {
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
