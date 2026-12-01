import {defineConfig} from 'vitest/config' ;

export default defineConfig({
    test: {
        setupFiles : ['test/setup.ts'],
        fileParallelism : false,
        env : {DATABASE_URL: 'postgres://postgres:Postgres@localhost:5432/ledger_test '},
    },
});