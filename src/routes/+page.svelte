<script>
import { onMount } from 'svelte';
import { Chessground } from 'chessground';
import 'chessground/assets/chessground.base.css';
import 'chessground/assets/chessground.brown.css';

let board = null;
let chess = null;
let fen = 'start';
let currentPosition = { fen: 'start', moves: [] };
let openingData = null;
let boardElement;
let selectedMoveIndex = -1;
let showVariations = false;
let repertoireName = 'My Repertoire';
let repertoireNotes = '';
let selectedSquare = null;
let legalMoves = new Map();
let boardOrientation = 'white'; // 'white' or 'black'
let repertoireColor = 'white'; // 'white' or 'black' - which side we're building repertoire for

// Enhanced move tree structure
let moveTree = {
  id: 'root',
  fen: 'start',
  moves: [],
  notes: '',
  variations: []
};

onMount(async () => {
  const { Chess } = await import('chess.js');
  chess = new Chess();

  board = Chessground(boardElement, {
    fen: 'start',
    movable: {
      free: false,
      color: 'both',
      dests: getLegalMoves()
    },
    orientation: boardOrientation, // Pass orientation
    events: {
      move: (orig, dest, piece) => {
        // Handle pawn promotion
        let promotion = 'q'; // Default to queen
        if (piece === 'p' && (dest[1] === '8' || dest[1] === '1')) {
          // Pawn reaching the last rank - promote to queen
          promotion = 'q';
        }
        
        const move = chess.move({ from: orig, to: dest, promotion });
        if (move) {
          fen = chess.fen();
          addMoveToTree(orig, dest, move.san);
          selectedSquare = null;
          legalMoves = getLegalMoves();
          updateBoard();
        }
      },
      select: (key) => {
        handleSquareSelect(key);
      }
    }
  });
  
  // Initialize legal moves
  legalMoves = getLegalMoves();
  
  // Add keyboard event listener for Escape key and flip board
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && selectedSquare) {
      selectedSquare = null;
      board.set({ movable: { dests: getLegalMoves() } });
    }
    if (e.key === 'f' || e.key === 'F') {
      toggleBoardOrientation();
    }
    if (e.key === 'b' || e.key === 'B') {
      toggleRepertoireColor();
    }
  });
});

function getLegalMoves() {
  if (!chess) return new Map();
  
  const moves = chess.moves({ verbose: true });
  const legalMovesMap = new Map();
  
  moves.forEach(move => {
    if (!legalMovesMap.has(move.from)) {
      legalMovesMap.set(move.from, []);
    }
    legalMovesMap.get(move.from).push(move.to);
  });
  
  return legalMovesMap;
}

function handleSquareSelect(key) {
  if (!key) {
    selectedSquare = null;
    board.set({ movable: { dests: getLegalMoves() } });
    return;
  }
  
  // If no square is selected, select this square if it has a piece and legal moves
  if (!selectedSquare) {
    const piece = chess.get(key);
    if (piece && legalMoves.has(key)) {
      selectedSquare = key;
      // Highlight only legal destinations for this piece
      const dests = new Map();
      dests.set(key, legalMoves.get(key));
      board.set({ movable: { dests } });
    }
  } else {
    // If a square is already selected, try to make a move
    if (legalMoves.has(selectedSquare) && legalMoves.get(selectedSquare).includes(key)) {
      // This is a valid move, let Chessground handle it
      board.move(selectedSquare, key);
    } else {
      // Invalid move or selecting a different piece
      const piece = chess.get(key);
      if (piece && legalMoves.has(key)) {
        selectedSquare = key;
        const dests = new Map();
        dests.set(key, legalMoves.get(key));
        board.set({ movable: { dests } });
      } else {
        // Clicked on empty square or invalid piece - clear selection
        selectedSquare = null;
        board.set({ movable: { dests: getLegalMoves() } });
      }
    }
  }
}

function addMoveToTree(from, to, san) {
  const newMove = {
    id: Date.now().toString(),
    from,
    to,
    san,
    fen,
    notes: '',
    variations: []
  };
  
  currentPosition.moves.push(newMove);
  currentPosition = currentPosition; // trigger reactivity
}

function updateBoard() {
  if (board) {
    legalMoves = getLegalMoves();
    board.set({ 
      fen,
      movable: { 
        dests: selectedSquare ? new Map([[selectedSquare, legalMoves.get(selectedSquare) || []]]) : legalMoves
      }
    });
  }
}

function toggleBoardOrientation() {
  boardOrientation = boardOrientation === 'white' ? 'black' : 'white';

  if (board) {
    board.destroy();
    board = null;
  }

  // Clear board DOM
  boardElement.innerHTML = '';

  board = Chessground(boardElement, {
    fen: fen,
    orientation: boardOrientation,
    movable: {
      free: false,
      color: 'both',
      dests: getLegalMoves()
    },
    events: {
      move: (orig, dest, piece) => {
        let promotion = 'q';
        if (piece === 'p' && (dest[1] === '8' || dest[1] === '1')) {
          promotion = 'q';
        }

        const move = chess.move({ from: orig, to: dest, promotion });
        if (move) {
          fen = chess.fen();
          addMoveToTree(orig, dest, move.san);
          selectedSquare = null;
          legalMoves = getLegalMoves();
          updateBoard();
        }
      },
      select: (key) => {
        handleSquareSelect(key);
      }
    }
  });

  legalMoves = getLegalMoves();

  board.redrawAll();
}

function toggleRepertoireColor() {
  repertoireColor = repertoireColor === 'white' ? 'black' : 'white';
  
  // Automatically flip board orientation to match repertoire color
  if (boardOrientation !== repertoireColor) {
    toggleBoardOrientation();
  }
}

async function goToPosition(targetFen) {
  const { Chess } = await import('chess.js');
  chess = new Chess(targetFen);
  fen = targetFen;
  selectedSquare = null;
  updateBoard();
}

async function addVariation(moveIndex) {
  // Reset to the position before this move
  const { Chess } = await import('chess.js');
  const tempChess = new Chess();
  
  // Replay moves up to the target position
  for (let i = 0; i < moveIndex; i++) {
    tempChess.move(currentPosition.moves[i]);
  }
  
  // Add variation
  currentPosition.moves[moveIndex].variations.push({
    id: Date.now().toString(),
    fen: tempChess.fen(),
    moves: [],
    notes: ''
  });
  
  currentPosition = currentPosition;
}

function addMoveNote(moveIndex, note) {
  currentPosition.moves[moveIndex].notes = note;
  currentPosition = currentPosition;
}

function saveRepertoire() {
  const repertoire = {
    name: repertoireName,
    notes: repertoireNotes,
    moveTree: currentPosition,
    createdAt: new Date().toISOString()
  };
  
  localStorage.setItem('chessRepertoire', JSON.stringify(repertoire));
  alert('Repertoire saved!');
}

function loadRepertoire() {
  const saved = localStorage.getItem('chessRepertoire');
  if (saved) {
    const repertoire = JSON.parse(saved);
    repertoireName = repertoire.name;
    repertoireNotes = repertoire.notes;
    currentPosition = repertoire.moveTree;
    
    // Update board to current position
    if (currentPosition.moves.length > 0) {
      const lastMove = currentPosition.moves[currentPosition.moves.length - 1];
      fen = lastMove.fen;
      updateBoard();
    }
  }
}

async function fetchLichessOpening() {
  const fenToQuery = fen === 'start' ? undefined : fen;
  const url = fenToQuery
    ? `https://explorer.lichess.ovh/masters?fen=${encodeURIComponent(fenToQuery)}`
    : 'https://explorer.lichess.ovh/masters?fen=rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR%20w%20KQkq%20-%200%201';
  const res = await fetch(url);
  openingData = await res.json();
}

async function resetBoard() {
  const { Chess } = await import('chess.js');
  chess = new Chess();
  fen = 'start';
  currentPosition = { fen: 'start', moves: [] };
  selectedSquare = null;
  updateBoard();
}
</script>

<div class="container">
  <h1>Chess Repertoire Builder</h1>
  
  <div class="controls">
    <input 
      bind:value={repertoireName} 
      placeholder="Repertoire Name" 
      class="repertoire-name"
    />
    <button on:click={saveRepertoire} class="btn btn-primary">Save Repertoire</button>
    <button on:click={loadRepertoire} class="btn btn-secondary">Load Repertoire</button>
    <button on:click={resetBoard} class="btn btn-warning">Reset Board</button>
    <button on:click={fetchLichessOpening} class="btn btn-info">Show Lichess Data</button>
    <button on:click={toggleRepertoireColor} class="btn btn-repertoire">
      {repertoireColor === 'white' ? 'White' : 'Black'} Repertoire
    </button>
  </div>

  <div class="main-content">
    <div class="board-section">
      <div bind:this={boardElement} class="chess-board cg-board"></div>
      <div class="position-info">
        <p><strong>Current FEN:</strong> {fen}</p>
        <p><strong>Moves played:</strong> {currentPosition.moves.length}</p>
        <p><strong>Current Orientation:</strong> {boardOrientation === 'white' ? 'White' : 'Black'}</p>
        <p><strong>Repertoire Color:</strong> {repertoireColor === 'white' ? 'White' : 'Black'}</p>
        {#if selectedSquare}
          <p><strong>Selected:</strong> {selectedSquare}</p>
        {/if}
        <div class="move-instructions">
          <p><strong>How to move:</strong></p>
          <ul>
            <li>Drag and drop pieces</li>
            <li>Click a piece, then click destination</li>
            <li>Click any square to deselect</li>
            <li>Press Escape to clear selection</li>
            <li>Press F to flip board</li>
            <li>Press B to toggle repertoire color</li>
          </ul>
        </div>
      </div>
    </div>

    <div class="repertoire-section">
      <h3>Repertoire Notes</h3>
      <textarea 
        bind:value={repertoireNotes} 
        placeholder="Add general notes about this repertoire..."
        class="notes-textarea"
      ></textarea>
      
      <h3>Move Tree</h3>
      <div class="move-tree">
        {#each currentPosition.moves as move, i}
          <div class="move-item" class:selected={selectedMoveIndex === i}>
            <span class="move-number">{Math.floor(i/2) + 1}.</span>
            <span class="move-san">{move.san}</span>
            <div class="move-actions">
              <button on:click={() => selectedMoveIndex = i} class="btn-small">Edit</button>
              <button on:click={() => addVariation(i)} class="btn-small">Add Variation</button>
            </div>
            {#if move.notes}
              <div class="move-notes">📝 {move.notes}</div>
            {/if}
            {#if move.variations && move.variations.length > 0}
              <div class="variations">
                {#each move.variations as variation, vIndex}
                  <div class="variation-item">
                    <span class="variation-label">Variation {vIndex + 1}</span>
                    <span class="variation-moves">{variation.moves.length} moves</span>
                  </div>
                {/each}
              </div>
            {/if}
          </div>
        {/each}
      </div>

      {#if selectedMoveIndex >= 0}
        <div class="move-editor">
          <h4>Edit Move {selectedMoveIndex + 1}</h4>
          <textarea 
            placeholder="Add notes for this move..."
            class="move-notes-input"
            on:input={(e) => addMoveNote(selectedMoveIndex, e.target.value)}
            value={currentPosition.moves[selectedMoveIndex]?.notes || ''}
          ></textarea>
          <button on:click={() => selectedMoveIndex = -1} class="btn-small">Close</button>
        </div>
      {/if}
    </div>
  </div>

  {#if openingData}
    <div class="opening-data">
      <h3>Lichess Opening Explorer</h3>
      <pre>{JSON.stringify(openingData, null, 2)}</pre>
    </div>
  {/if}
</div>

<style>
  .container {
    max-width: 1200px;
    margin: 0 auto;
    padding: 20px;
  }

  .controls {
    margin-bottom: 20px;
    display: flex;
    gap: 10px;
    flex-wrap: wrap;
  }

  .btn {
    padding: 8px 16px;
    border: none;
    border-radius: 4px;
    cursor: pointer;
    font-size: 14px;
  }

  .btn-primary { background-color: #007bff; color: white; }
  .btn-secondary { background-color: #6c757d; color: white; }
  .btn-warning { background-color: #ffc107; color: black; }
  .btn-info { background-color: #17a2b8; color: white; }
  .btn-small { padding: 4px 8px; font-size: 12px; }
  .btn-orientation { background-color: #28a745; color: white; }
  .btn-repertoire { background-color: #6f42c1; color: white; }

  .main-content {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 30px;
  }

  .board-section {
    display: flex;
    flex-direction: column;
    align-items: center;
  }

  .chess-board {
    width: 400px;
    height: 400px;
    margin-bottom: 20px;
  }

  .position-info {
    text-align: center;
    font-size: 14px;
  }

  .move-instructions {
    margin-top: 15px;
    text-align: left;
    background: #f8f9fa;
    padding: 10px;
    border-radius: 4px;
  }

  .move-instructions ul {
    margin: 5px 0;
    padding-left: 20px;
  }

  .move-instructions li {
    margin: 2px 0;
    font-size: 12px;
  }

  .repertoire-section {
    background: #f8f9fa;
    padding: 20px;
    border-radius: 8px;
  }

  .repertoire-name {
    padding: 8px;
    border: 1px solid #ddd;
    border-radius: 4px;
    font-size: 16px;
  }

  .notes-textarea {
    width: 100%;
    height: 100px;
    padding: 10px;
    border: 1px solid #ddd;
    border-radius: 4px;
    resize: vertical;
  }

  .move-tree {
    max-height: 400px;
    overflow-y: auto;
  }

  .move-item {
    padding: 10px;
    border: 1px solid #ddd;
    margin-bottom: 5px;
    border-radius: 4px;
    background: white;
  }

  .move-item.selected {
    border-color: #007bff;
    background: #e3f2fd;
  }

  .move-number {
    font-weight: bold;
    margin-right: 10px;
  }

  .move-san {
    font-family: monospace;
    font-size: 16px;
  }

  .move-actions {
    float: right;
    display: flex;
    gap: 5px;
  }

  .move-notes {
    margin-top: 5px;
    font-size: 12px;
    color: #666;
  }

  .variations {
    margin-top: 5px;
  }

  .variation-item {
    font-size: 12px;
    color: #666;
    margin-left: 20px;
  }

  .move-editor {
    margin-top: 20px;
    padding: 15px;
    background: white;
    border-radius: 4px;
    border: 1px solid #ddd;
  }

  .move-notes-input {
    width: 100%;
    height: 80px;
    padding: 8px;
    border: 1px solid #ddd;
    border-radius: 4px;
    resize: vertical;
    margin-bottom: 10px;
  }

  .opening-data {
    margin-top: 30px;
    padding: 20px;
    background: #f8f9fa;
    border-radius: 8px;
  }

  .opening-data pre {
    max-height: 300px;
    overflow-y: auto;
    background: white;
    padding: 15px;
    border-radius: 4px;
  }

  @media (max-width: 768px) {
    .main-content {
      grid-template-columns: 1fr;
    }
    
    .chess-board {
      width: 300px;
      height: 300px;
    }
  }
</style>
