import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import StockSearchInput from '../../../components/StockSearchInput';

interface GlobalStockSearchProps {
  watchlistSymbols?: string[];
}

export default function GlobalStockSearch({ watchlistSymbols = [] }: GlobalStockSearchProps) {
  const navigate = useNavigate();
  const [value, setValue] = useState('');

  return (
    <div className="home-search-wrap">
      <StockSearchInput
        variant="hero"
        showQuotes
        value={value}
        onChange={setValue}
        onSelect={(item) => {
          setValue('');
          navigate(`/charts/${encodeURIComponent(item.symbol)}`);
        }}
        placeholder="Search stocks, companies, or symbols..."
        ariaLabel="Global stock search"
        watchlistSymbols={watchlistSymbols}
        maxResults={8}
      />
      <p className="home-search-hint">NSE · BSE instruments · latest available price · Enter opens the chart</p>
    </div>
  );
}
