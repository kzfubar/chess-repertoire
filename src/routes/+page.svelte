<script>
  import { onMount } from 'svelte';
  import { Chessground } from 'chessground';
  import 'chessground/assets/chessground.base.css';
  import 'chessground/assets/chessground.brown.css';
  
  import RepertoireGraph from './RepertoireGraph.svelte';
  
  let board = null;
  let chess = null;
  let fen = 'start';
  let boardElement;
  let selectedSquare = null;
  let legalMoves = new Map();
  let boardOrientation = 'white';
  
  let repertoireColor = 'white';
  let repertoireName = 'My Repertoire';
  let repertoireNotes = '';
  let hoveredMove = null;
  let openingData = null;
  
  // New graph-based structure
  let repertoireGraph = {
    nodes: {
      'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1': {
        fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
        isRoot: true,
        notes: 'Starting position'
      }
    },
    edges: []
  };
  
  // Keep moveTree for backward compatibility during transition
  let moveTree = {
    id: 'root',
    fen: 'start',
    moves: [],
    notes: '',
    variations: []
  };
  
  let fullMoveHistory = [];
  let currentHistoryIndex = -1;
  let currentPath = [];
  let currentNode = moveTree;
  
  let repertoires = [];
  
  let selectedRepertoireId = null;
  let showRepertoireModal = false;
  let saveStatus = '';
  let isLoading = false;
  let showDropdown = false;

  
  onMount(async () => {
    const { Chess } = await import('chess.js');
    chess = new Chess();
    await loadRepertoires();
    initializeBoard();
    document.addEventListener('keydown', handleKeydown);
    document.addEventListener('click', handleClickOutside);
    
    return () => {
      document.removeEventListener('keydown', handleKeydown);
      document.removeEventListener('click', handleClickOutside);
      if (board) {
        board.destroy();
      }
    };
  });
  
  function initializeBoard() {
    if (board) {
      board.destroy();
      board = null;
    }
    boardElement.innerHTML = '';
  
    board = Chessground(boardElement, {
      fen,
      orientation: boardOrientation,
      movable: {
        free: false,
        color: 'both',
        dests: getLegalMoves()
      },
      drawable: {
        enabled: true,
        visible: true,
        defaultSnapToValidMove: true,
        eraseOnClick: false,
        shapes: []
      },
      events: {
        move: handleBoardMove,
        select: handleSquareSelect
      }
    });
    legalMoves = getLegalMoves();
    board.redrawAll();
  }
  
  function handleBoardMove(orig, dest, piece) {
    const move = chess.move({ from: orig, to: dest, promotion: 'q' });
    if (move) {
      fen = chess.fen();
      // Add move to both tree and graph for backward compatibility
      addMoveToTree(orig, dest, move.san);
      addMoveToGraph(orig, dest, move.san);
      selectedSquare = null;
      legalMoves = getLegalMoves();
      updateBoard();
    }
  }
  
  function getLegalMoves() {
    if (!chess) return new Map();
    const moves = chess.moves({ verbose: true });
    const map = new Map();
    for (const move of moves) {
      if (!map.has(move.from)) map.set(move.from, []);
      map.get(move.from).push(move.to);
    }
    return map;
  }
  
  function handleSquareSelect(key) {
    if (!key) {
      selectedSquare = null;
      board.set({ movable: { dests: getLegalMoves() } });
      return;
    }
    const piece = chess.get(key);
    if (!selectedSquare) {
      if (piece && legalMoves.has(key)) {
        selectedSquare = key;
        const dests = new Map();
        dests.set(key, legalMoves.get(key));
        board.set({ movable: { dests } });
      }
    } else {
      if (legalMoves.has(selectedSquare) && legalMoves.get(selectedSquare).includes(key)) {
        board.move(selectedSquare, key);
      } else if (piece && legalMoves.has(key)) {
        selectedSquare = key;
        const dests = new Map();
        dests.set(key, legalMoves.get(key));
        board.set({ movable: { dests } });
      } else {
        selectedSquare = null;
        board.set({ movable: { dests: getLegalMoves() } });
      }
    }
  }
  
  function addMoveToTree(from, to, san) {
    const newMove = {
      id: Date.now().toString(), from, to, san, fen, notes: '', moves: [], variations: []
    };
    if (!currentNode.moves) currentNode.moves = [];
    currentNode.moves.push(newMove);
    currentPath.push(currentNode.moves.length - 1);
    currentNode = newMove;
    
    // Update the graph representation
    updateRepertoireGraph();
  
    fullMoveHistory = fullMoveHistory.slice(0, currentHistoryIndex + 1);
    fullMoveHistory.push({ 
      move: newMove, 
      treePath: [...currentPath], 
      timestamp: Date.now(),
      isRepertoireMove: false // This is a new move made during analysis
    });
    currentHistoryIndex = fullMoveHistory.length - 1;
  }
  
  // Add a function to add moves directly to the graph
  function addMoveToGraph(from, to, san) {
    // Normalize FENs
    const fromFen = fen === 'start' 
      ? 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
      : fen.split(' ').slice(0, 4).join(' ');
    
    const toFen = fen.split(' ').slice(0, 4).join(' ');
    
    // Add nodes if they don't exist
    if (!repertoireGraph.nodes[fromFen]) {
      repertoireGraph.nodes[fromFen] = {
        fen: fromFen,
        isRoot: fromFen === 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
        notes: ''
      };
    }
    
    if (!repertoireGraph.nodes[toFen]) {
      repertoireGraph.nodes[toFen] = {
        fen: toFen,
        isRoot: false,
        notes: ''
      };
    }
    
    // Add edge
    const edge = {
      src: fromFen,
      dst: toFen,
      san: san,
      uci: from + to,
      notes: ''
    };
    
    // Check if edge already exists
    const edgeExists = repertoireGraph.edges.some(e => 
      e.src === edge.src && e.dst === edge.dst && e.san === edge.san
    );
    
    if (!edgeExists) {
      repertoireGraph.edges.push(edge);
    }
    
    // Update the tree representation for backward compatibility
    updateMoveTree();
  }
  
  function updateBoard() {
    if (board) {
      legalMoves = getLegalMoves();
      board.set({ 
        fen,
        movable: { dests: selectedSquare ? new Map([[selectedSquare, legalMoves.get(selectedSquare) || []]]) : legalMoves }
      });
    }
  }
  
  function handleClickOutside(event) {
    const dropdown = event.target.closest('.custom-dropdown');
    if (!dropdown && showDropdown) {
      showDropdown = false;
    }
  }

  function handleKeydown(e) {
    switch (e.key) {
      case 'Escape':
        if (selectedSquare) {
          selectedSquare = null;
          board.set({ movable: { dests: getLegalMoves() } });
        }
        if (showDropdown) {
          showDropdown = false;
        }
        break;
      case 'f': case 'F':
        toggleBoardOrientation();
        break;
      case 'b': case 'B':
        toggleRepertoireColor();
        break;
      case 'ArrowLeft':
        e.preventDefault();
        goBackOneMove();
        break;
      case 'ArrowRight':
        e.preventDefault();
        goForwardOneMove();
        break;
      case 'ArrowUp':
        e.preventDefault();
        goToStart();
        break;
      case 'ArrowDown':
        e.preventDefault();
        goToEnd();
        break;
    }
  }
  
  function toggleBoardOrientation() {
    boardOrientation = boardOrientation === 'white' ? 'black' : 'white';
    initializeBoard();
  }
  
  function toggleRepertoireColor() {
    repertoireColor = repertoireColor === 'white' ? 'black' : 'white';
    if (boardOrientation !== repertoireColor) toggleBoardOrientation();
  }
  
  async function goBackOneMove() {
    if (currentHistoryIndex <= -1) return;
    currentHistoryIndex--;
    await navigateToHistoryPosition();
  }
  
  async function goForwardOneMove() {
    if (currentHistoryIndex >= fullMoveHistory.length - 1) return;
    currentHistoryIndex++;
    await navigateToHistoryPosition();
  }
  
  async function goToStart() {
    currentHistoryIndex = -1;
    await navigateToHistoryPosition();
  }
  
  async function goToEnd() {
    currentHistoryIndex = fullMoveHistory.length - 1;
    await navigateToHistoryPosition();
  }
  
  async function navigateToHistoryPosition() {
    const { Chess } = await import('chess.js');
    chess = new Chess();
    
    // Reset to root
    currentNode = moveTree;
    currentPath = [];
    
    // Navigate through the move history and update currentNode and currentPath
    for (let i = 0; i <= currentHistoryIndex; i++) {
      const historyEntry = fullMoveHistory[i];
      chess.move(historyEntry.move);
      
      // Update currentNode and currentPath based on the tree path
      if (historyEntry.treePath) {
        currentPath = [...historyEntry.treePath];
        currentNode = navigateToNode(moveTree, currentPath);
      }
    }
    
    fen = chess.fen();
    selectedSquare = null;
    updateBoard();
  }

  async function navigateToHistoryMove(moveIndex) {
    if (moveIndex < -1 || moveIndex >= fullMoveHistory.length) {
      return; // Invalid index
    }
    
    currentHistoryIndex = moveIndex;
    await navigateToHistoryPosition();
  }

  function navigateToNode(node, path) {
    let current = node;
    for (const index of path) {
      if (current.moves && current.moves[index]) {
        current = current.moves[index];
      } else {
        break;
      }
    }
    return current;
  }
  
  async function loadRepertoires() {
    try {
      const response = await fetch('/api/repertoires');
      if (response.ok) {
        const loadedRepertoires = await response.json();
        if (Array.isArray(loadedRepertoires)) {
          // Filter out corrupted repertoires
          const validRepertoires = loadedRepertoires.filter(repertoire => {
            // Check if repertoire has basic required structure
            if (!repertoire || !repertoire.id || !repertoire.name) {
              console.warn('Filtering out repertoire with missing basic fields:', repertoire);
              return false;
            }
            
            // Check if graph data is valid (if present)
            if (repertoire.graph) {
              try {
                if (!validateGraph(repertoire.graph)) {
                  console.warn('Filtering out repertoire with invalid graph structure:', repertoire.id);
                  return false;
                }
              } catch (error) {
                console.warn('Error validating graph for repertoire:', repertoire.id, error);
                return false;
              }
            }
            
            return true;
          });
          
          repertoires = validRepertoires;
          
          // Select the first available repertoire
          if (repertoires.length > 0 && !selectedRepertoireId) {
            try {
              selectedRepertoireId = repertoires[0].id;
              await onRepertoireChange();
            } catch (error) {
              console.error('Error loading first repertoire:', error);
              // Try to load the next repertoire if available
              if (repertoires.length > 1) {
                try {
                  selectedRepertoireId = repertoires[1].id;
                  await onRepertoireChange();
                } catch (secondError) {
                  console.error('Error loading second repertoire:', secondError);
                  // Reset to no selection if all fail
                  selectedRepertoireId = null;
                }
              } else {
                selectedRepertoireId = null;
              }
            }
          }
        } else {
          console.error('Invalid response format:', loadedRepertoires);
          repertoires = [];
        }
      } else {
        console.error('Failed to load repertoires:', response.status);
        repertoires = [];
      }
    } catch (error) {
      console.error('Error loading repertoires:', error);
      repertoires = [];
    }
  }

  // Add missing function definitions
  async function selectRepertoire(repertoireId) {
    selectedRepertoireId = repertoireId;
    showDropdown = false;
    await handleRepertoireSelect();
  }

  async function handleRepertoireSelect() {
    if (selectedRepertoireId === 'create-new') {
      createNewRepertoire();
      // Reset the dropdown to show the newly created repertoire
      selectedRepertoireId = repertoires[repertoires.length - 1].id;
    } else {
      await onRepertoireChange();
    }
  }

  async function onRepertoireChange() {
    if (!selectedRepertoireId) {
      // No repertoire selected, reset to initial state
      repertoireColor = 'white';
      repertoireName = '';
      repertoireNotes = '';
      moveTree = { fen: 'start', moves: [] };
      repertoireGraph = {
        nodes: {
          'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1': {
            fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
            isRoot: true,
            notes: ''
          }
        },
        edges: []
      };
      fullMoveHistory = [];
      currentHistoryIndex = -1;
      currentPath = [];
      currentNode = moveTree;
      
      // Reset board to starting position
      const { Chess } = await import('chess.js');
      chess = new Chess();
      fen = 'start';
      selectedSquare = null;
      initializeBoard();
      return;
    }
    
    const selectedRepertoire = repertoires.find(r => r.id === selectedRepertoireId);
    if (selectedRepertoire) {
      repertoireColor = selectedRepertoire.color;
      repertoireName = selectedRepertoire.name;
      repertoireNotes = selectedRepertoire.notes;
      
      // Handle both old and new formats for backward compatibility
      try {
        if (selectedRepertoire.graph) {
          // New graph format
          repertoireGraph = selectedRepertoire.graph;
          // Validate the graph before converting
          if (validateGraph(repertoireGraph)) {
            moveTree = graphToTree(repertoireGraph);
          } else {
            console.error('Invalid graph structure in repertoire, resetting to empty');
            moveTree = { fen: 'start', moves: [] };
            repertoireGraph = {
              nodes: {
                'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1': {
                  fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
                  isRoot: true,
                  notes: ''
                }
              },
              edges: []
            };
          }
        } else if (selectedRepertoire.moveTree) {
          // Old tree format - convert to graph
          moveTree = selectedRepertoire.moveTree;
          repertoireGraph = treeToGraph(moveTree);
        } else {
          // No data - initialize empty
          moveTree = { fen: 'start', moves: [] };
          repertoireGraph = {
            nodes: {
              'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1': {
                fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
                isRoot: true,
                notes: ''
              }
            },
            edges: []
          };
        }
      } catch (error) {
        console.error('Error converting repertoire data format:', error);
        // Fallback to empty repertoire if conversion fails
        moveTree = { fen: 'start', moves: [] };
        repertoireGraph = {
          nodes: {
            'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1': {
              fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
              isRoot: true,
              notes: ''
            }
          },
          edges: []
        };
      }
      
      fullMoveHistory = selectedRepertoire.fullHistory || [];
      
      // Mark all existing moves as repertoire moves
      fullMoveHistory = fullMoveHistory.map(entry => ({
        ...entry,
        isRepertoireMove: true
      }));
      
      // Always start at the beginning when loading a repertoire
      currentHistoryIndex = -1;
      currentPath = [];
      currentNode = moveTree;
      
      // Reset board to starting position
      const { Chess } = await import('chess.js');
      chess = new Chess();
      fen = 'start';
      selectedSquare = null;
      initializeBoard();
    }
  }

  function createNewRepertoire() {
    const newId = `repertoire-${Date.now()}`;
    const newRepertoire = {
      id: newId,
      name: `New Repertoire ${repertoires.length + 1}`,
      color: 'white',
      notes: '',
      graph: {
        nodes: {
          'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1': {
            fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
            isRoot: true,
            notes: ''
          }
        },
        edges: []
      },
      fullHistory: [],
      currentHistoryIndex: -1,
      currentPath: []
    };
    repertoires = [...repertoires, newRepertoire];
    selectedRepertoireId = newId;
    onRepertoireChange();
  }

  async function saveRepertoire() {
    if (!selectedRepertoireId) {
      // No repertoire selected, create a new one
      createNewRepertoire();
      // Wait a moment for the new repertoire to be created
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    
    const selectedRepertoire = repertoires.find(r => r.id === selectedRepertoireId);
    if (selectedRepertoire) {
      // Mark all current moves as repertoire moves before saving
      const updatedFullHistory = fullMoveHistory.map(entry => ({
        ...entry,
        isRepertoireMove: true
      }));
      
      // Update the repertoire data - now using graph format
      selectedRepertoire.name = repertoireName;
      selectedRepertoire.color = repertoireColor;
      selectedRepertoire.notes = repertoireNotes;
      selectedRepertoire.graph = repertoireGraph; // Save graph instead of moveTree
      selectedRepertoire.fullHistory = updatedFullHistory;
      selectedRepertoire.currentHistoryIndex = currentHistoryIndex;
      selectedRepertoire.currentPath = currentPath;
      
      // Update the local fullMoveHistory to reflect the changes
      fullMoveHistory = updatedFullHistory;
      
      try {
        isLoading = true;
        saveStatus = 'Saving...';
        const response = await fetch('/api/repertoires', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(selectedRepertoire)
        });
        
        if (response.ok) {
          const result = await response.json();
          saveStatus = 'Saved successfully!';
          console.log('Repertoire saved successfully:', result);
          
          // Clear status after 3 seconds
          setTimeout(() => {
            saveStatus = '';
          }, 3000);
        } else {
          console.error('Failed to save repertoire:', response.status);
          const error = await response.json();
          console.error('Error details:', error);
          saveStatus = 'Save failed!';
        }
      } catch (error) {
        console.error('Error saving repertoire:', error);
        saveStatus = 'Save failed!';
      } finally {
        isLoading = false;
      }
    }
  }

  async function deleteRepertoire(repertoireId) {
    if (!confirm('Are you sure you want to delete this repertoire? This action cannot be undone.')) {
      return;
    }
    
    try {
      const response = await fetch('/api/repertoires', {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ id: repertoireId })
      });
      
      if (response.ok) {
        // Remove from local array
        repertoires = repertoires.filter(r => r.id !== repertoireId);
        
        // If the deleted repertoire was selected, select the first available one
        if (selectedRepertoireId === repertoireId) {
          if (repertoires.length > 0) {
            selectedRepertoireId = repertoires[0].id;
            await onRepertoireChange();
          } else {
            // No repertoires left, reset to initial state
            selectedRepertoireId = null;
            repertoireColor = 'white';
            repertoireName = '';
            repertoireNotes = '';
            moveTree = { fen: 'start', moves: [] };
            repertoireGraph = {
              nodes: {
                'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1': {
                  fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
                  isRoot: true,
                  notes: ''
                }
              },
              edges: []
            };
            fullMoveHistory = [];
            currentHistoryIndex = -1;
            currentPath = [];
            currentNode = moveTree;
            
            // Reset board to starting position
            const { Chess } = await import('chess.js');
            chess = new Chess();
            fen = 'start';
            selectedSquare = null;
            initializeBoard();
          }
        }
      } else {
        console.error('Failed to delete repertoire:', response.status);
      }
    } catch (error) {
      console.error('Error deleting repertoire:', error);
    }
  }

  async function resetBoard() {
    const { Chess } = await import('chess.js');
    chess = new Chess();
    fen = 'start';
    selectedSquare = null;
    fullMoveHistory = [];
    currentHistoryIndex = -1;
    currentPath = [];
    currentNode = moveTree;
    initializeBoard();
  }

  async function resetCorruptedRepertoire() {
    if (!selectedRepertoireId) return;
    
    if (confirm('This will reset the current repertoire to an empty state. All moves will be lost. Continue?')) {
      try {
        // Reset to empty state
        moveTree = { fen: 'start', moves: [] };
        repertoireGraph = {
          nodes: {
            'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1': {
              fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
              isRoot: true,
              notes: ''
            }
          },
          edges: []
        };
        fullMoveHistory = [];
        currentHistoryIndex = -1;
        currentPath = [];
        currentNode = moveTree;
        
        // Reset board
        const { Chess } = await import('chess.js');
        chess = new Chess();
        fen = 'start';
        selectedSquare = null;
        initializeBoard();
        
        // Save the reset repertoire
        await saveRepertoire();
        
        alert('Repertoire has been reset successfully.');
      } catch (error) {
        console.error('Error resetting repertoire:', error);
        alert('Error resetting repertoire. Please try again.');
      }
    }
  }

  async function fetchLichessOpening() {
    try {
      // Convert 'start' to the actual starting position FEN
      const fenToSend = fen === 'start' ? 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1' : fen;
      const response = await fetch(`https://explorer.lichess.ovh/lichess?fen=${encodeURIComponent(fenToSend)}`);
      if (response.ok) {
        openingData = await response.json();
      } else {
        console.error('Failed to fetch opening data:', response.status, response.statusText);
      }
    } catch (error) {
      console.error('Failed to fetch opening data:', error);
    }
  }

  function displayRepertoire() {
    showRepertoireModal = true;
  }

  function closeRepertoireModal() {
    showRepertoireModal = false;
  }

    function makeMove(san) {
    if (!chess) return;
    const move = chess.move(san);
    if (move) {
      fen = chess.fen();
      // Add move to both tree and graph for backward compatibility
      addMoveToTree(move.from, move.to, move.san);
      addMoveToGraph(move.from, move.to, move.san);
      selectedSquare = null;
      legalMoves = getLegalMoves();
      updateBoard();
    }
  }

  function showMoveArrow(move) {
    hoveredMove = move;
    if (board) {
      board.setShapes([{
        orig: move.uci.slice(0, 2),
        dest: move.uci.slice(2, 4),
        brush: 'green'
      }]);
    }
  }

  function clearMoveArrow() {
    hoveredMove = null;
    if (board) {
      board.setShapes([]);
    }
  }

  function getMovePercents(move) {
    const total = move.white + move.black + move.draws;
    return {
      total,
      whitePct: total > 0 ? Math.round((move.white / total) * 100) : 0,
      blackPct: total > 0 ? Math.round((move.black / total) * 100) : 0,
      drawPct: total > 0 ? Math.round((move.draws / total) * 100) : 0
    };
  }

  async function navigateToMove(path) {
    // Navigate to the specified move in the tree
    currentPath = [...path];
    currentNode = navigateToNode(moveTree, currentPath);
    
    // Reconstruct the chess position
    const { Chess } = await import('chess.js');
    chess = new Chess();
    
    // Build the move history up to this point
    fullMoveHistory = [];
    currentHistoryIndex = -1;
    
    let current = moveTree;
    for (let i = 0; i < path.length; i++) {
      if (current.moves && current.moves[path[i]]) {
        const move = current.moves[path[i]];
        chess.move(move);
        fullMoveHistory.push({ 
          move, 
          treePath: path.slice(0, i + 1), 
          timestamp: Date.now() 
        });
        currentHistoryIndex = i;
        current = move;
      }
    }
    
    fen = chess.fen();
    selectedSquare = null;
    updateBoard();
  }

  // Computed property for current position
  $: currentPosition = {
    moves: fullMoveHistory.slice(0, currentHistoryIndex + 1).map(h => h.move)
  };

  function isMoveInRepertoire(moveIndex) {
    // Check if the move at the given index is part of the current repertoire tree
    if (moveIndex >= fullMoveHistory.length) return false;
    
    const historyEntry = fullMoveHistory[moveIndex];
    
    // If the move has the isRepertoireMove flag, use that
    if (historyEntry.hasOwnProperty('isRepertoireMove')) {
      return historyEntry.isRepertoireMove;
    }
    
    // For moves loaded from JSON (legacy), check if they have treePath
    if (!historyEntry.treePath) return false;
    
    // Check if this path exists in the current move tree
    let current = moveTree;
    for (const index of historyEntry.treePath) {
      if (!current.moves || !current.moves[index]) {
        return false;
      }
      current = current.moves[index];
    }
    
    return true;
  }

  // Add this function to handle navigation from the graph board
  async function handleNavigateToFen(event) {
    showRepertoireModal = false;
    const fen = event.detail.fen;
    // Set the main board to this FEN
    await setBoardToFen(fen);
  }

  async function setBoardToFen(fenString) {
    const { Chess } = await import('chess.js');
    chess = new Chess(fenString);
    fen = chess.fen();
    selectedSquare = null;
    legalMoves = getLegalMoves();
    updateBoard();
    // Optionally, clear move history or try to match the move tree
  }

  // Conversion functions between tree and graph formats
  function treeToGraph(tree) {
    const nodes = {};
    const edges = [];
    
    // Helper function to normalize FEN (remove last two numbers)
    function normalizeFen(fen) {
      if (fen === 'start') {
        return 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
      }
      const parts = fen.split(' ');
      return parts.slice(0, 4).join(' '); // Remove move counter and halfmove clock
    }
    
    // Add root node
    const rootFen = normalizeFen(tree.fen);
    nodes[rootFen] = {
      fen: rootFen,
      isRoot: true,
      notes: tree.notes || ''
    };
    
    // Recursive function to build graph
    function addNodeToGraph(node, parentFen = null) {
      if (!node.moves) return;
      
      node.moves.forEach((move) => {
        const moveFen = normalizeFen(move.fen);
        
        // Create or get the target node
        if (!nodes[moveFen]) {
          nodes[moveFen] = {
            fen: moveFen,
            isRoot: false,
            notes: move.notes || ''
          };
        }
        
        // Add edge
        edges.push({
          src: parentFen || rootFen,
          dst: moveFen,
          san: move.san,
          uci: move.from + move.to,
          notes: move.notes || ''
        });
        
        // Recursively process child moves
        addNodeToGraph(move, moveFen);
      });
    }
    
    // Build the graph starting from root
    addNodeToGraph(tree);
    
    return { nodes, edges };
  }
  
  function graphToTree(graph) {
    if (!graph.nodes || Object.keys(graph.nodes).length === 0) {
      return { fen: 'start', moves: [] };
    }
    
    // Find root node
    const rootFen = Object.keys(graph.nodes).find(fen => graph.nodes[fen].isRoot) || 
                   Object.keys(graph.nodes)[0];
    
    if (!rootFen) return { fen: 'start', moves: [] };
    
    // Build adjacency list
    const adjacency = {};
    graph.edges.forEach(edge => {
      if (!adjacency[edge.src]) adjacency[edge.src] = [];
      adjacency[edge.src].push({
        ...edge,
        fen: edge.dst,
        from: edge.uci.slice(0, 2),
        to: edge.uci.slice(2, 4)
      });
    });
    
    // Track visited nodes to prevent cycles
    const visited = new Set();
    
    // Recursive function to build tree with cycle detection
    function buildTree(fen, depth = 0) {
      // Prevent infinite recursion with depth limit
      if (depth > 100) {
        console.warn('Maximum depth reached in buildTree, possible cycle detected');
        return { fen: fen, notes: '', moves: [] };
      }
      
      // Check for cycles
      if (visited.has(fen)) {
        console.warn('Cycle detected in graph at FEN:', fen);
        return { fen: fen, notes: '', moves: [] };
      }
      
      const node = graph.nodes[fen];
      if (!node) {
        console.warn('Node not found for FEN:', fen);
        return { fen: fen, notes: '', moves: [] };
      }
      
      const moves = adjacency[fen] || [];
      
      // Mark this node as visited for this branch
      visited.add(fen);
      
      const result = {
        fen: fen,
        notes: node.notes || '',
        moves: moves.map(move => ({
          ...move,
          moves: buildTree(move.dst, depth + 1).moves
        }))
      };
      
      // Remove from visited set when backtracking
      visited.delete(fen);
      
      return result;
    }
    
    return buildTree(rootFen);
  }
  
  // Convert current moveTree to graph format
  function updateRepertoireGraph() {
    repertoireGraph = treeToGraph(moveTree);
  }
  
  // Validate graph structure to prevent infinite recursion
  function validateGraph(graph) {
    if (!graph || !graph.nodes || !graph.edges) {
      return false;
    }
    
    // Check for basic structure
    if (Object.keys(graph.nodes).length === 0) {
      return false;
    }
    
    // Check for cycles by doing a simple depth-first search
    const visited = new Set();
    const recursionStack = new Set();
    
    function hasCycle(fen) {
      if (recursionStack.has(fen)) {
        return true; // Cycle detected
      }
      
      if (visited.has(fen)) {
        return false; // Already processed
      }
      
      visited.add(fen);
      recursionStack.add(fen);
      
      // Check all outgoing edges
      const outgoingEdges = graph.edges.filter(edge => edge.src === fen);
      for (const edge of outgoingEdges) {
        if (hasCycle(edge.dst)) {
          return true;
        }
      }
      
      recursionStack.delete(fen);
      return false;
    }
    
    // Check from root node
    const rootFen = Object.keys(graph.nodes).find(fen => graph.nodes[fen].isRoot) || 
                   Object.keys(graph.nodes)[0];
    
    return !hasCycle(rootFen);
  }
  
  // Convert graph back to tree format
  function updateMoveTree() {
    if (validateGraph(repertoireGraph)) {
      moveTree = graphToTree(repertoireGraph);
    } else {
      console.error('Invalid graph structure detected, resetting to empty tree');
      moveTree = { fen: 'start', moves: [] };
    }
  }
</script>

<div class="container">
  <h1>Chess Repertoire Builder</h1>
  
  <div class="controls">
    <div class="repertoire-selector">
      <label for="repertoire-select">Select Repertoire:</label>
      <div class="repertoire-controls">
        <div class="custom-dropdown">
          <div class="dropdown-header {selectedRepertoireId ? 'has-selection' : ''}" on:click={() => showDropdown = !showDropdown}>
            {#if selectedRepertoireId === 'create-new'}
              <span class="dropdown-text create-new">+ Create New Repertoire</span>
            {:else if selectedRepertoireId}
              {@const selectedRepertoire = repertoires.find(r => r.id === selectedRepertoireId)}
              {#if selectedRepertoire}
                <span class="dropdown-text repertoire-{selectedRepertoire.color}">{selectedRepertoire.name}</span>
              {/if}
            {:else}
              <span class="dropdown-text">Select a repertoire</span>
            {/if}
            <span class="dropdown-arrow">▼</span>
          </div>
          {#if showDropdown}
            <div class="dropdown-options">
              {#if repertoires.length === 0}
                <div class="dropdown-option disabled">No repertoires available</div>
              {:else}
                {#each repertoires as repertoire}
                  <div 
                    class="dropdown-option repertoire-{repertoire.color}"
                    on:click={() => selectRepertoire(repertoire.id)}
                  >
                    {repertoire.name}
                  </div>
                {/each}
              {/if}
              <div 
                class="dropdown-option create-new"
                on:click={() => selectRepertoire('create-new')}
              >
                + Create New Repertoire
              </div>
            </div>
          {/if}
        </div>
        {#if repertoires.length > 0 && selectedRepertoireId}
          <button 
            on:click={() => deleteRepertoire(selectedRepertoireId)}
            class="btn btn-danger btn-small"
            title="Delete current repertoire"
          >
            ×
          </button>
        {/if}
      </div>
    </div>
    <button on:click={saveRepertoire} class="btn btn-primary" disabled={isLoading}>
      {isLoading ? 'Saving...' : 'Save Repertoire'}
    </button>
    {#if saveStatus}
      <span class="save-status {saveStatus.includes('failed') ? 'error' : 'success'}">{saveStatus}</span>
    {/if}
    <button on:click={fetchLichessOpening} class="btn btn-info">Show Lichess Data</button>
    <button on:click={displayRepertoire} class="btn btn-secondary">Display Repertoire</button>
    <button on:click={toggleRepertoireColor} class="btn btn-repertoire">
      {repertoireColor === 'white' ? 'White' : 'Black'} Repertoire
    </button>
    {#if selectedRepertoireId}
      <button on:click={resetCorruptedRepertoire} class="btn btn-warning">Reset Repertoire</button>
    {/if}
  </div>

  <div class="main-content-3col">
    <div class="notes-section">
      <h3>Repertoire Notes</h3>
      {#if selectedRepertoireId}
        <textarea 
          bind:value={repertoireNotes} 
          placeholder="Add general notes about this repertoire..."
          class="notes-textarea"
        ></textarea>
      {:else}
        <textarea 
          disabled
          placeholder="Create a repertoire first to add notes..."
          class="notes-textarea"
        ></textarea>
      {/if}
    </div>
    <div class="board-section centered">
      <div bind:this={boardElement} class="chess-board cg-board"></div>
      <div class="position-info">
        <p><strong>Current FEN:</strong> {fen}</p>
        <p><strong>Moves played:</strong> {currentPosition.moves.length}</p>
        <p><strong>Current Orientation:</strong> {boardOrientation === 'white' ? 'White' : 'Black'}</p>
        <p><strong>Repertoire Color:</strong> {repertoireColor === 'white' ? 'White' : 'Black'}</p>
        <p><strong>History Position:</strong> {currentHistoryIndex + 1} / {fullMoveHistory.length + 1}</p>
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
            <li>Press ← to go back one move</li>
            <li>Press → to go forward one move</li>
            <li>Press Home to go to start</li>
            <li>Press End to go to end</li>
          </ul>
        </div>
      </div>
    </div>
    <div class="explorer-section">
      <h3>Opening Explorer</h3>
      {#if openingData}
        <div class="opening-explorer">
          <div class="opening-stats-compact">
            <div class="stat-compact">
              <span class="stat-label">Total:</span>
              <span class="stat-value">{openingData.white + openingData.black + openingData.draws}</span>
            </div>
          </div>
          {#if openingData.moves && openingData.moves.length > 0}
            <div class="moves-rows">
              {#each openingData.moves.slice(0, 10) as move (move.san)}
                {#if move}
                  <div class="move-row" 
                       on:click={() => makeMove(move.san)}
                       on:mouseenter={() => showMoveArrow(move)}
                       on:mouseleave={() => clearMoveArrow()}>
                    <span class="move-san-compact">{move.san}</span>
                    <span class="move-games-compact">{getMovePercents(move).total.toLocaleString()}</span>
                    <div class="bar-container">
                      <div class="bar-white" style="width: {getMovePercents(move).whitePct}%;"></div>
                      <div class="bar-draw" style="width: {getMovePercents(move).drawPct}%; left: {getMovePercents(move).whitePct}%;"></div>
                      <div class="bar-black" style="width: {getMovePercents(move).blackPct}%; left: {getMovePercents(move).whitePct + getMovePercents(move).drawPct}%;"></div>
                      <div class="bar-labels">
                        <span class="bar-label bar-label-white" style="left:0;width:{getMovePercents(move).whitePct}%;">{getMovePercents(move).whitePct}%</span>
                        {#if getMovePercents(move).drawPct > 0}
                          <span class="bar-label bar-label-draw" style="left:{getMovePercents(move).whitePct}%;width:{getMovePercents(move).drawPct}%;">{getMovePercents(move).drawPct}%</span>
                        {/if}
                        <span class="bar-label bar-label-black" style="left:{getMovePercents(move).whitePct + getMovePercents(move).drawPct}%;width:{getMovePercents(move).blackPct}%;">{getMovePercents(move).blackPct}%</span>
                      </div>
                    </div>
                  </div>
                {/if}
              {/each}
            </div>
          {/if}
        </div>
      {:else}
        <div class="explorer-placeholder">
          <p>Click "Show Lichess Data" to see opening statistics</p>
        </div>
      {/if}
      <h3>Move History</h3>
      <div class="move-history">
        {#each fullMoveHistory as historyEntry, i}
          {#if i % 2 === 0}
            <span class="move-number">{Math.floor(i/2) + 1}.</span>
          {/if}
          <span 
            class="move-history-item {isMoveInRepertoire(i) ? 'in-repertoire' : ''} {i === currentHistoryIndex ? 'current-move' : ''}"
            on:click={() => navigateToHistoryMove(i)}
            title="Click to go to this move"
          >
            {historyEntry.move.san}
          </span>
        {/each}
      </div>
    </div>
  </div>

  {#if showRepertoireModal}
    <RepertoireGraph 
      {repertoireGraph}
      currentFen={fen}
      {repertoireName}
      {repertoireNotes}
      {selectedRepertoireId}
      onSaveRepertoire={saveRepertoire}
      onClose={closeRepertoireModal}
      on:navigateToMove={(event) => navigateToMove(event.detail.path)}
      on:navigateToFen={handleNavigateToFen}
    />
  {/if}

</div>

<style>
  .container {
    max-width: 1200px;
    margin: 0 auto;
    padding: 20px;
    background: #FDF5E6;
    min-height: 100vh;
  }

  .controls {
    margin-bottom: 20px;
    display: flex;
    gap: 10px;
    flex-wrap: wrap;
    align-items: center;
  }

  .repertoire-selector {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .repertoire-selector label {
    font-size: 12px;
    font-weight: bold;
    color: #495057;
  }

  .repertoire-controls {
    display: flex;
    gap: 8px;
    align-items: center;
  }

  .custom-dropdown {
    position: relative;
    min-width: 200px;
  }

  .dropdown-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 0;
    border: 1px solid #ddd;
    border-radius: 4px;
    background: white;
    cursor: pointer;
    font-size: 14px;
    min-height: 20px;
    overflow: hidden;
  }
  .dropdown-header.has-selection {
    background: transparent;
    border: none;
    box-shadow: none;
    padding: 0;
  }
  .dropdown-text {
    flex: 1;
    padding: 0;
    font-weight: 500;
    width: 100%;
    display: block;
    border-radius: 0;
  }
  .dropdown-arrow {
    margin-left: 8px;
    font-size: 12px;
    color: #666;
  }

  .dropdown-options {
    position: absolute;
    top: 100%;
    left: 0;
    right: 0;
    background: white;
    border: 1px solid #ddd;
    border-top: none;
    border-radius: 0 0 4px 4px;
    box-shadow: 0 2px 8px rgba(0,0,0,0.1);
    z-index: 1000;
    max-height: 200px;
    overflow-y: auto;
  }

  .dropdown-option {
    padding: 0;
    cursor: pointer;
    border-bottom: 1px solid #f0f0f0;
    transition: background-color 0.2s;
  }

  .dropdown-option:last-child {
    border-bottom: none;
  }

  .dropdown-option:hover {
    background-color: #f8f9fa;
  }

  .dropdown-option.disabled {
    color: #999;
    cursor: not-allowed;
  }

  .dropdown-option.repertoire-white {
    background: linear-gradient(90deg, #f0f0f0 0%, #ffffff 100%);
    color: #333;
    padding: 8px 12px;
  }

  .dropdown-option.repertoire-black {
    background: linear-gradient(90deg, #333333 0%, #555555 100%);
    color: #ffffff;
    padding: 8px 12px;
  }

  .dropdown-option.create-new {
    background: linear-gradient(90deg, #8FBC8F 0%, #90EE90 100%);
    color: #2F4F2F;
    font-weight: bold;
    padding: 8px 12px;
  }

  .dropdown-text.repertoire-white {
    background: linear-gradient(90deg, #f0f0f0 0%, #ffffff 100%);
    color: #333;
    padding: 8px 12px;
  }

  .dropdown-text.repertoire-black {
    background: linear-gradient(90deg, #333333 0%, #555555 100%);
    color: #ffffff;
    padding: 8px 12px;
  }

  .dropdown-text.create-new {
    background: linear-gradient(90deg, #8FBC8F 0%, #90EE90 100%);
    color: #2F4F2F;
    font-weight: bold;
    padding: 8px 12px;
  }

  .save-status {
    padding: 8px 12px;
    border-radius: 4px;
    font-size: 14px;
    font-weight: bold;
  }

  .save-status.success {
    background-color: #F5DEB3;
    color: #8B4513;
    border: 1px solid #DEB887;
  }

  .save-status.error {
    background-color: #F4A460;
    color: #8B4513;
    border: 1px solid #D2691E;
  }

  .btn {
    padding: 8px 16px;
    border: none;
    border-radius: 4px;
    cursor: pointer;
    font-size: 14px;
  }

  .btn-primary { background-color: #8B4513; color: white; }
  .btn-secondary { background-color: #A0522D; color: white; }
  .btn-warning { background-color: #D2691E; color: white; }
  .btn-info { background-color: #CD853F; color: white; }
  .btn-success { background-color: #8FBC8F; color: white; }
  .btn-danger { background-color: #B8860B; color: white; }
  .btn-small { padding: 4px 8px; font-size: 12px; }
  .btn-orientation { background-color: #8FBC8F; color: white; }
  .btn-repertoire { background-color: #8B4513; color: white; }

  .main-content-3col {
    display: grid;
    grid-template-columns: 1fr 420px 1.2fr;
    gap: 30px;
    align-items: flex-start;
    margin-top: 30px;
  }
  .notes-section {
    background: #FAEBD7;
    padding: 20px;
    border-radius: 8px;
    min-width: 220px;
    max-width: 320px;
    height: fit-content;
    border: 1px solid #DEB887;
  }
  .explorer-section {
    background: #FAEBD7;
    padding: 20px;
    border-radius: 8px;
    min-width: 260px;
    max-width: 400px;
    height: fit-content;
    border: 1px solid #DEB887;
  }
  .centered {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: flex-start;
  }

  .board-section {
    /* now handled by .centered */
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
    background: #FAEBD7;
    padding: 10px;
    border-radius: 4px;
    border: 1px solid #DEB887;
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

  .opening-explorer {
    background: #FAEBD7;
    border: 1px solid #DEB887;
    border-radius: 4px;
    padding: 8px;
    margin-bottom: 10px;
  }

  .opening-stats-compact {
    display: flex;
    justify-content: space-between;
    margin-bottom: 8px;
    padding: 4px;
    background: #DEB887;
    border-radius: 4px;
  }

  .stat-compact {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
  }

  .stat-compact .stat-label {
    font-size: 10px;
    color: #6c757d;
    font-weight: normal;
  }

  .stat-compact .stat-value {
    font-size: 14px;
    font-weight: bold;
    color: #8B4513;
  }

  .moves-compact {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 8px;
  }

  .move-compact {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 8px 12px;
    background: #f8f9fa;
    border: 1px solid #e9ecef;
    border-radius: 4px;
    cursor: pointer;
    transition: background-color 0.2s;
  }

  .move-compact:hover {
    background: #e9ecef;
  }

  .move-san-compact {
    font-family: monospace;
    font-size: 14px;
    font-weight: bold;
  }

  .move-freq-compact {
    font-size: 12px;
    color: #28a745;
    font-weight: bold;
  }

  .move-games-compact {
    font-size: 10px;
    color: #6c757d;
  }

  .explorer-placeholder {
    text-align: center;
    padding: 20px;
    color: #8B4513;
    background: #FAEBD7;
    border-radius: 4px;
    border: 1px solid #DEB887;
  }

  .move-history {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    padding: 10px;
    background: #FAEBD7;
    border-radius: 4px;
    font-family: monospace;
    align-items: center;
    border: 1px solid #DEB887;
  }

  .move-history-item {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .move-number {
    font-weight: bold;
    color: #495057;
  }

  .move-san-history {
    font-size: 14px;
  }

  .moves-rows {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .move-row {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 3px 0;
    border-bottom: 1px solid #f0f0f0;
    cursor: pointer;
    font-size: 12px;
  }
  .move-row:last-child {
    border-bottom: none;
  }
  .move-san-compact {
    width: 36px;
    font-family: monospace;
    font-weight: bold;
    color: #fff;
    background: #333;
    border-radius: 3px;
    text-align: center;
    padding: 2px 0;
    margin-right: 4px;
  }
  .move-games-compact {
    width: 80px;
    color: #888;
    font-size: 10px;
    text-align: right;
    margin-right: 8px;
  }
  .move-pct-compact {
    width: 36px;
    color: #888;
    font-size: 12px;
    text-align: right;
    margin-right: 8px;
  }
  .bar-container {
    position: relative;
    flex: 1;
    height: 16px;
    background: #d6d8db;
    border: 1px solid #bfc2c7;
    border-radius: 4px;
    overflow: hidden;
    display: flex;
    align-items: center;
    min-width: 120px;
    margin-left: 8px;
  }
  .bar-white {
    position: absolute;
    left: 0;
    top: 0;
    height: 100%;
    background: #fff;
    z-index: 1;
  }
  .bar-draw {
    position: absolute;
    top: 0;
    height: 100%;
    background: #bbb;
    z-index: 2;
  }
  .bar-black {
    position: absolute;
    top: 0;
    height: 100%;
    background: #222;
    z-index: 3;
  }
  .bar-labels {
    position: absolute;
    width: 100%;
    top: 0;
    left: 0;
    height: 100%;
    pointer-events: none;
    z-index: 4;
  }
  .bar-label {
    position: absolute;
    top: 0;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    font-weight: bold;
    text-align: center;
    font-size: 10px;
    pointer-events: none;
    overflow: hidden;
  }
  .bar-label-white {
    color: #222;
  }
  .bar-label-draw {
    color: #222;
  }
  .bar-label-black {
    color: #fff;
  }

  .move-history-item {
    background: #DEB887;
    border: 1px solid #8B4513;
    border-radius: 3px;
    padding: 2px 6px;
    color: #8B4513;
    cursor: pointer;
    transition: background-color 0.2s, transform 0.1s;
    display: inline-block;
  }

  .move-history-item:hover {
    background: #D2691E;
    color: white;
    transform: scale(1.05);
  }

  .move-history-item.in-repertoire {
    background: #8FBC8F;
    border: 1px solid #556B2F;
    color: #2F4F2F;
  }

  .move-history-item.current-move {
    background: #8B4513;
    border: 1px solid #654321;
    color: white;
    font-weight: bold;
  }

  .move-history-item.in-repertoire.current-move {
    background: #556B2F;
    border: 1px solid #2F4F2F;
    color: white;
  }

  @media (max-width: 768px) {
    .main-content-3col {
      grid-template-columns: 1fr;
    }
    .notes-section, .explorer-section {
      max-width: 100%;
      min-width: 0;
      margin-bottom: 20px;
    }
    .chess-board {
      width: 300px;
      height: 300px;
    }
  }
</style>
