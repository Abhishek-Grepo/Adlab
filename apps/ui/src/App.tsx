import { Routes, Route } from 'react-router-dom'
import Layout from './components/Layout'
import CampaignList from './pages/CampaignList'
import CreateCampaign from './pages/CreateCampaign'
import CampaignDetail from './pages/CampaignDetail'
import Scraper from './pages/Scraper'

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<CampaignList />} />
        <Route path="/campaigns/new" element={<CreateCampaign />} />
        <Route path="/campaigns/:id" element={<CampaignDetail />} />
        <Route path="/scraper" element={<Scraper />} />
      </Route>
    </Routes>
  )
}
