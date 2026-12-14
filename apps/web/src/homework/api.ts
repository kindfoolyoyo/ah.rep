import { createContext, useContext } from 'react'
import { httpApi } from './httpApi'

// Only the explicit demo workspace supplies a local provider.
export const HomeworkContext = createContext(httpApi)
export const useHomeworkApi = () => useContext(HomeworkContext)
