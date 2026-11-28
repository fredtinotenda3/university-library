@echo off
REM Removes the old pre-tenancy files, then sets up the database.
if exist "app\admin\book-requests\[id]\page.tsx" del /q "app\admin\book-requests\[id]\page.tsx"
if exist "app\admin\book-requests\[id]\receipt\page.tsx" del /q "app\admin\book-requests\[id]\receipt\page.tsx"
if exist "app\admin\book-requests\page.tsx" del /q "app\admin\book-requests\page.tsx"
if exist "app\admin\books\[id]\page.tsx" del /q "app\admin\books\[id]\page.tsx"
if exist "app\api\admin\book-requests\[id]\return\route.ts" del /q "app\api\admin\book-requests\[id]\return\route.ts"
if exist "app\api\admin\book-requests\[id]\route.ts" del /q "app\api\admin\book-requests\[id]\route.ts"
if exist "app\api\admin\users\[id]\route.ts" del /q "app\api\admin\users\[id]\route.ts"
if exist "app\api\admin\users\route.ts" del /q "app\api\admin\users\route.ts"
if exist "app\api\auth\imagekit\route.ts" del /q "app\api\auth\imagekit\route.ts"
if exist "components\ImageUpload.tsx" del /q "components\ImageUpload.tsx"
if exist "components\admin\AccountRequests.tsx" del /q "components\admin\AccountRequests.tsx"
if exist "components\admin\ApproveAccountButton.tsx" del /q "components\admin\ApproveAccountButton.tsx"
if exist "components\admin\BorrowRequests.tsx" del /q "components\admin\BorrowRequests.tsx"
if exist "components\admin\DeleteBookButton.tsx" del /q "components\admin\DeleteBookButton.tsx"
if exist "components\admin\DenyAccountButton.tsx" del /q "components\admin\DenyAccountButton.tsx"
if exist "components\admin\RecentlyAddedBooks.tsx" del /q "components\admin\RecentlyAddedBooks.tsx"
if exist "components\admin\ReturnBookButton.tsx" del /q "components\admin\ReturnBookButton.tsx"
if exist "components\admin\Search.tsx" del /q "components\admin\Search.tsx"
if exist "components\admin\SearchResults.tsx" del /q "components\admin\SearchResults.tsx"
if exist "components\admin\StatsCards.tsx" del /q "components\admin\StatsCards.tsx"
for %%d in (app\admin\book-requests app\api\admin app\api\auth\imagekit) do if exist %%d rmdir /s /q %%d
if exist migrations\0002_tenancy_and_hardening.sql del /q migrations\0002_tenancy_and_hardening.sql
if exist migrations\meta\0002_snapshot.json del /q migrations\meta\0002_snapshot.json
if exist .env.local del /q .env.local
node scripts\relink-snapshot.mjs || exit /b 1
call npm install || exit /b 1
call npm run db:baseline || exit /b 1
call npm run db:migrate || exit /b 1
call npm run typecheck || exit /b 1
call npm test || exit /b 1
echo.
echo ALL DONE. Start the app with: npm run dev
