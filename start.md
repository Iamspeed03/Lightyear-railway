cd lightyear-engine

go run .\cmd\api      

cd cockpit

npm install

npm run dev

$env:Path += ";C:\Program Files\PostgreSQL\18\bin"

psql -U postgres -d lightyear
