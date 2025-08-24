<script>
  import { onMount, createEventDispatcher } from 'svelte';
  import { Chessground } from 'chessground';
  import 'chessground/assets/chessground.base.css';
  import 'chessground/assets/chessground.brown.css';

  const dispatch = createEventDispatcher();

  export let repertoireGraph = { 
    nodes: {
      'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq': {
        fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq',
        notes: 'Starting position'
      }
    }, 
    edges: [] 
  };
  export let currentFen = 'start';
  export let repertoireName = '';
  export let onSaveRepertoire = () => {};
  export let onClose = () => {};

  let graphContainer;
  let selectedNode = null;
  let hoveredEdge = null;
  let nodeElements = new Map();
  let edgeElements = new Map();
  let graphData = { nodes: [], edges: [] };
  let zoom = 1;
  let pan = { x: 0, y: 0 };
  let isDragging = false;
  let lastMousePos = { x: 0, y: 0 };

  // Chess board for displaying positions
  let board = null;
  let boardElement;
  let currentBoardFen = 'start';
  let interactionSetup = false;
  // Watch for changes in the repertoireGraph prop
  $: if (repertoireGraph && Object.keys(repertoireGraph.nodes || {}).length > 0) {
    console.log('RepertoireGraph prop changed, reprocessing data');
    // Use setTimeout to avoid recursion issues
    setTimeout(() => {
      processGraphData();
    }, 0);
  }

  onMount(() => {
    console.log('RepertoireGraph mounted, repertoireGraph:', repertoireGraph);
    processGraphData();
    initializeBoard();
  });

  // Set up graph interaction when graphContainer is available
  $: if (graphContainer) {
    setupGraphInteraction();
  }

  function processGraphData() {
    console.log('Processing graph data:', repertoireGraph);
    
    // Ensure we have valid data
    if (!repertoireGraph || !repertoireGraph.nodes) {
      console.log('No valid graph data, using default');
      // Don't modify the prop directly, just use default data for processing
      const defaultData = {
        nodes: {
          'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq': {
            fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq',
            notes: 'Starting position'
          }
        },
        edges: []
      };
      
      // Convert the default data to a format suitable for visualization
      const nodes = Object.entries(defaultData.nodes).map(([fen, nodeData]) => ({
        id: fen,
        fen: fen,
        notes: nodeData.notes || '',
        x: Math.random() * 600 + 100,
        y: Math.random() * 400 + 100
      }));

      const edges = defaultData.edges.map(edge => ({
        id: `${edge.src}-${edge.dst}-${edge.san}`,
        source: edge.src,
        target: edge.dst,
        san: edge.san,
        uci: edge.uci,
        notes: edge.notes || ''
      }));

      graphData = { nodes, edges };
    } else {
      // Convert the graph data to a format suitable for visualization
      const nodes = Object.entries(repertoireGraph.nodes).map(([fen, nodeData]) => ({
        id: fen,
        fen: fen,
        notes: nodeData.notes || '',
        x: Math.random() * 600 + 100, // Random initial positions
        y: Math.random() * 400 + 100
      }));

      const edges = (repertoireGraph.edges || []).map(edge => ({
        id: `${edge.src}-${edge.dst}-${edge.san}`,
        source: edge.src,
        target: edge.dst,
        san: edge.san,
        uci: edge.uci,
        notes: edge.notes || ''
      }));

      graphData = { nodes, edges };
    }
    
    console.log('Processed graph data:', graphData);
    console.log('Nodes count:', graphData.nodes.length, 'Edges count:', graphData.edges.length);
    
    // Position starting position node at center
    const startingPosition = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq';
    const startNode = graphData.nodes.find(n => n.fen === startingPosition);
    if (startNode) {
      startNode.x = 300;
      startNode.y = 200;
      console.log('Positioned starting position node at center');
    }
    
    // If no starting position node, position first node at center
    if (graphData.nodes.length > 0 && !startNode) {
      graphData.nodes[0].x = 300;
      graphData.nodes[0].y = 200;
      console.log('Positioned first node at center');
    }
  }

  function setupGraphInteraction() {
    if (!graphContainer || interactionSetup) return;
    interactionSetup = true;

    // Mouse wheel zoom
    graphContainer.addEventListener('wheel', (e) => {
      e.preventDefault();
      const delta = e.deltaY > 0 ? 0.9 : 1.1;
      zoom = Math.max(0.1, Math.min(3, zoom * delta));
      updateTransform();
    });

    // Pan with mouse drag
    graphContainer.addEventListener('mousedown', (e) => {
      // Allow dragging from any part of the graph container
      // Check if we're clicking on the container itself or its direct children
      if (e.target === graphContainer || 
          e.target.classList.contains('graph-container-inner') || 
          e.target.classList.contains('edges-layer') ||
          e.target.tagName === 'svg' ||
          e.target.tagName === 'line' ||
          e.target.tagName === 'text') {
        isDragging = true;
        lastMousePos = { x: e.clientX, y: e.clientY };
        graphContainer.style.cursor = 'grabbing';
        e.preventDefault();
      }
    });

    document.addEventListener('mousemove', (e) => {
      if (isDragging) {
        const deltaX = e.clientX - lastMousePos.x;
        const deltaY = e.clientY - lastMousePos.y;
        pan.x += deltaX;
        pan.y += deltaY;
        lastMousePos = { x: e.clientX, y: e.clientY };
        updateTransform();
      }
    });

    document.addEventListener('mouseup', () => {
      if (isDragging) {
        isDragging = false;
        graphContainer.style.cursor = 'grab';
      }
    });
  }

  function updateTransform() {
  if (!graphContainer) return;

  // Apply pan/zoom directly to the inner container (graphContainer is already .graph-container-inner)
  graphContainer.style.transform = `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`;

  // Keep absolute positions in model space (unchanged by pan/zoom)
  graphData.nodes.forEach(node => {
    const nodeElement = nodeElements.get(node.id);
    if (nodeElement) {
      nodeElement.style.left = `${node.x}px`;
      nodeElement.style.top = `${node.y}px`;
    }
  });

  graphData.edges.forEach(edge => {
    const edgeElement = edgeElements.get(edge.id);
    if (edgeElement) {
      const sourceNode = graphData.nodes.find(n => n.id === edge.source);
      const targetNode = graphData.nodes.find(n => n.id === edge.target);
      if (sourceNode && targetNode) {
        edgeElement.setAttribute('x1', sourceNode.x);
        edgeElement.setAttribute('y1', sourceNode.y);
        edgeElement.setAttribute('x2', targetNode.x);
        edgeElement.setAttribute('y2', targetNode.y);
        const labelElement = edgeElement.nextElementSibling;
        if (labelElement && labelElement.tagName === 'text') {
          labelElement.setAttribute('x', (sourceNode.x + targetNode.x) / 2);
          labelElement.setAttribute('y', (sourceNode.y + targetNode.y) / 2);
        }
      }
    }
  });
}

  function initializeBoard() {
    if (board) {
      board.destroy();
      board = null;
    }
    if (boardElement) {
      boardElement.innerHTML = '';
      
      board = Chessground(boardElement, {
        fen: currentBoardFen,
        orientation: 'white',
        movable: { free: false },
        drawable: { enabled: false },
        events: {}
      });
    }
  }

  function showPosition(fen) {
    currentBoardFen = fen;
    if (board) {
      board.set({ fen });
    }
  }

  function selectNode(node) {
    selectedNode = node;
    showPosition(node.fen);
  }

  function navigateToNode(node) {
    // Dispatch event to parent to navigate to this position
    dispatch('navigateToFen', { fen: node.fen });
  }

  function getNodeColor(node) {
    const startingPosition = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq';
    if (node.fen === startingPosition) return '#8FBC8F';
    if (node.fen === currentFen) return '#FFD700';
    return '#DEB887';
  }

  function getNodeSize(node) {
    const startingPosition = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq';
    if (node.fen === startingPosition) return 60;
    if (node.fen === currentFen) return 50;
    return 40;
  }

  function getEdgeColor(edge) {
    if (hoveredEdge === edge) return '#FF6B6B';
    return '#8B4513';
  }

  function getEdgeWidth(edge) {
    if (hoveredEdge === edge) return 3;
    return 2;
  }

  function resetView() {
    zoom = 1;
    pan = { x: 0, y: 0 };
    updateTransform();
  }

  function fitToView() {
    if (graphData.nodes.length === 0) return;
    
    const padding = 50;
    let minX = Math.min(...graphData.nodes.map(n => n.x));
    let maxX = Math.max(...graphData.nodes.map(n => n.x));
    let minY = Math.min(...graphData.nodes.map(n => n.y));
    let maxY = Math.max(...graphData.nodes.map(n => n.y));
    
    const width = maxX - minX + padding * 2;
    const height = maxY - minY + padding * 2;
    
    const containerWidth = 800;
    const containerHeight = 600;
    
    zoom = Math.min(containerWidth / width, containerHeight / height, 1);
    
    pan.x = (containerWidth - width * zoom) / 2 - minX * zoom + padding * zoom;
    pan.y = (containerHeight - height * zoom) / 2 - minY * zoom + padding * zoom;
    
    updateTransform();
  }

  // Action functions for registering DOM elements
  function registerNode(nodeId) {
    return function(nodeElement) {
      if (nodeElement) {
        nodeElements.set(nodeId, nodeElement);
      }
    };
  }

  function registerEdge(edgeId) {
    return function(edgeElement) {
      if (edgeElement) {
        edgeElements.set(edgeId, edgeElement);
      }
    };
  }
</script>

<div class="repertoire-graph-modal">
  <div class="modal-overlay" on:click={onClose}></div>
  <div class="modal-content">
    <div class="modal-header">
      <h2>{repertoireName || 'Repertoire Graph'}</h2>
      <div class="modal-controls">
        <button class="btn btn-secondary" on:click={resetView}>Reset View</button>
        <button class="btn btn-secondary" on:click={fitToView}>Fit to View</button>
        <button class="btn btn-primary" on:click={onSaveRepertoire}>Save</button>
        <button class="btn btn-close" on:click={onClose}>×</button>
      </div>
    </div>

    <div class="modal-body">
      <div class="graph-container">


        <div class="graph-viewport">
          {#if graphData.nodes.length === 0}
            <div class="no-data-message">
              <p>No repertoire data available</p>
              <p>Debug info: {JSON.stringify(graphData)}</p>
            </div>
          {:else}
            <div 
              bind:this={graphContainer} 
              class="graph-container-inner"
            >
              <!-- Edges (lines between nodes) -->
              <svg class="edges-layer" width="100%" height="100%" style="position: absolute; top: 0; left: 0; pointer-events: none;">
                {#each graphData.edges as edge}
                  {@const sourceNode = graphData.nodes.find(n => n.id === edge.source)}
                  {@const targetNode = graphData.nodes.find(n => n.id === edge.target)}
                  {#if sourceNode && targetNode}
                    <line
                      use:registerEdge={edge.id}
                      x1={sourceNode.x}
                      y1={sourceNode.y}
                      x2={targetNode.x}
                      y2={targetNode.y}
                      stroke={getEdgeColor(edge)}
                      stroke-width={getEdgeWidth(edge)}
                      stroke-linecap="round"
                      on:mouseenter={() => hoveredEdge = edge}
                      on:mouseleave={() => hoveredEdge = null}
                      style="cursor: pointer;"
                    />
                    <!-- Move label -->
                    <text
                      x={(sourceNode.x + targetNode.x) / 2}
                      y={(sourceNode.y + targetNode.y) / 2}
                      text-anchor="middle"
                      dominant-baseline="middle"
                      font-size="12"
                      font-weight="bold"
                      fill="#8B4513"
                      style="pointer-events: none;"
                    >
                      {edge.san}
                    </text>
                  {/if}
                {/each}
              </svg>

              <!-- Nodes (chess positions) -->
              {#each graphData.nodes as node}
                <div
                  use:registerNode={node.id}
                  class="graph-node"
                  class:root={node.fen === 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq'}
                  class:current={node.fen === currentFen}
                  class:selected={selectedNode === node}
                  style="
                    left: {node.x}px;
                    top: {node.y}px;
                    width: {getNodeSize(node)}px;
                    height: {getNodeSize(node)}px;
                    background-color: {getNodeColor(node)};
                  "
                  on:click={() => selectNode(node)}
                  on:dblclick={() => navigateToNode(node)}
                  on:mousedown={(e) => e.stopPropagation()}
                >
                  {#if node.fen === 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq'}
                    <span class="node-label">Start</span>
                  {:else}
                    <span class="node-label">{node.fen.split(' ')[0].substring(0, 8)}...</span>
                  {/if}
                </div>
              {/each}
            </div>
          {/if}
        </div>

        <!-- Chess board for selected position -->
        <div class="board-section">
          <h3>Position Preview</h3>
          <div bind:this={boardElement} class="chess-board cg-board"></div>
          {#if selectedNode}
            <div class="position-details">
              <p><strong>FEN:</strong> <span class="fen-text">{selectedNode.fen}</span></p>
              {#if selectedNode.notes}
                <p><strong>Notes:</strong> {selectedNode.notes}</p>
              {/if}
            </div>
          {:else}
            <p class="no-selection">Click on a node to see the position</p>
          {/if}
        </div>
      </div>
    </div>
  </div>
</div>

<style>
  .repertoire-graph-modal {
    position: fixed;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    z-index: 1000;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .modal-overlay {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    background: rgba(0, 0, 0, 0.5);
  }

  .modal-content {
    position: relative;
    background: #FDF5E6;
    border-radius: 8px;
    box-shadow: 0 4px 20px rgba(0, 0, 0, 0.3);
    width: 90vw;
    max-width: 1200px;
    height: 90vh;
    max-height: 800px;
    display: flex;
    flex-direction: column;
  }

  .modal-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 20px;
    border-bottom: 2px solid #DEB887;
    background: #FAEBD7;
    border-radius: 8px 8px 0 0;
  }

  .modal-header h2 {
    margin: 0;
    color: #8B4513;
  }

  .modal-controls {
    display: flex;
    gap: 10px;
    align-items: center;
  }

  .modal-body {
    flex: 1;
    padding: 20px;
    overflow: hidden;
  }

  .graph-container {
    display: grid;
    grid-template-columns: 1fr 300px;
    gap: 20px;
    height: 100%;
  }



  .graph-viewport {
    position: relative;
    background: #FFF8DC;
    border: 2px solid #DEB887;
    border-radius: 8px;
    overflow: hidden;
    height: 500px;
    cursor: grab;
  }

  .graph-container-inner {
    position: relative;
    width: 100%;
    height: 100%;
    transform-origin: 0 0;
    cursor: grab;
    will-change: transform;
  }

  .edges-layer {
    position: absolute;
    top: 0;
    left: 0;
    pointer-events: none;
    z-index: 1;
    width: 100%;
    height: 100%;
  }

  .graph-node {
    position: absolute;
    border: 3px solid #8B4513;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: all 0.2s ease;
    transform: translate(-50%, -50%);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.2);
    z-index: 2;
    pointer-events: auto;
  }

  .graph-node:hover {
    transform: translate(-50%, -50%) scale(1.1);
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
  }

  .graph-node.root {
    border-color: #556B2F;
    border-width: 4px;
  }

  .graph-node.current {
    border-color: #FFD700;
    border-width: 4px;
  }

  .graph-node.selected {
    border-color: #FF6B6B;
    border-width: 4px;
  }

  .node-label {
    font-size: 10px;
    font-weight: bold;
    color: #8B4513;
    text-align: center;
    line-height: 1.2;
    pointer-events: none;
  }

  .board-section {
    background: #FAEBD7;
    padding: 15px;
    border-radius: 8px;
    border: 1px solid #DEB887;
    display: flex;
    flex-direction: column;
    align-items: center;
  }

  .board-section h3 {
    margin: 0 0 15px 0;
    color: #8B4513;
    text-align: center;
  }

  .chess-board {
    width: 200px;
    height: 200px;
    margin-bottom: 15px;
  }

  .position-details {
    text-align: center;
    font-size: 12px;
  }

  .fen-text {
    font-family: monospace;
    background: #FFF8DC;
    padding: 3px 6px;
    border-radius: 3px;
    font-size: 10px;
    word-break: break-all;
  }

  .no-selection {
    color: #8B4513;
    font-style: italic;
    text-align: center;
  }

  .btn {
    padding: 8px 16px;
    border: none;
    border-radius: 4px;
    cursor: pointer;
    font-size: 14px;
    transition: background-color 0.2s;
  }

  .btn-primary {
    background-color: #8B4513;
    color: white;
  }

  .btn-primary:hover {
    background-color: #A0522D;
  }

  .btn-secondary {
    background-color: #A0522D;
    color: white;
  }

  .btn-secondary:hover {
    background-color: #CD853F;
  }

  .btn-close {
    background-color: #B8860B;
    color: white;
    font-size: 18px;
    padding: 8px 12px;
    line-height: 1;
  }

  .btn-close:hover {
    background-color: #D2691E;
  }

  .btn-small {
    padding: 4px 8px;
    font-size: 12px;
  }

  .no-data-message {
    text-align: center;
    padding: 20px;
    color: #8B4513;
    font-style: italic;
  }

  @media (max-width: 768px) {
    .modal-content {
      width: 95vw;
      height: 95vh;
    }

    .graph-container {
      grid-template-columns: 1fr;
    }

    .board-section {
      order: -1;
    }

    .chess-board {
      width: 150px;
      height: 150px;
    }
  }
</style>
