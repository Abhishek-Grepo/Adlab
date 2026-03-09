import { createClient } from '@supabase/supabase-js'

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://czkygftsebymmjbiivpz.supabase.co'
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImN6a3lnZnRzZWJ5bW1qYmlpdnB6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzMwMzUyNjMsImV4cCI6MjA4ODYxMTI2M30.sFIMMpL1BBbtB9LJWl5wolG2XWXEe2A7HnrNElWzunE'

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
